// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {FHE, ebool, euint16, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IWinterWishMe} from "./IWinterWishMe.sol";

/// @title Winter Wish Me
/// @notice Snowball-cannon duel against Santa. The chambered snowball, Santa's peeks, coin flips and round seeds
///         are FHE handles; reveals are KMS-signed and verified on-chain with FHE.checkSignatures.
contract WinterWishMe is IWinterWishMe, ZamaEthereumConfig {
    uint8 public constant MAX_BUMPS = 4;
    uint8 public constant MAX_ITEM_SLOTS = 4;
    uint8 public constant ITEMS_PER_ROUND = 2;
    uint8 private constant NO_SLOT = type(uint8).max;
    /// @notice A pending SETUP reveal cannot be restarted before this delay: its seed is public before `resolve`, so a
    ///         free restart would let a player re-roll round 1 until the deal is good. The delay keeps the escape hatch
    ///         for a relayer stall.
    uint64 public constant SETUP_REROLL_DELAY = 10 minutes;

    struct Game {
        uint8 playerBumps;
        uint8 santaBumps;
        uint8 remaining;
        uint8 remainingRocks;
        uint8 round;
        uint8[4] playerItems;
        uint8[4] santaItems;
        bool playerAsleep;
        bool santaAsleep;
        bool mittenArmed; // mitten armed for the next fired shot (whoever's turn it is)
        bool flippedPublic; // player's Carrot flipped the chambered snowball
        bool nextKnown; // chambered snowball is certain (r == 0 or r == n): plaintext, no handle
        bool nextKnownIsRock;
        ebool next; // chambered snowball when !nextKnown, true = rock
        SantaMode santaMode;
        bool santaMittenConditional; // Santa's mitten applies iff the peeked snowball is revealed rock
        bool aimPublic;
        bool atSanta; // target of the pending shot when aimPublic
        Actor turn;
        Phase phase;
        PendingKind pendingKind;
        Actor pendingActor;
        bytes32[] pendingHandles;
        uint64 nonce;
        // v2 EXCHANGE layout: [playerShell, santaShell, aux?, seed?]
        bool exAux;
        bool exSeed;
        uint8 exActs; // bit0: Santa replies if the player's shot is rock, bit1: if snow
        uint64 setupSince; // block time the SETUP reveal opened (SETUP_REROLL_DELAY)
    }

    /// @dev Public state Santa decides on (current, or one branch of a pending exchange).
    struct Table {
        uint8 playerBumps;
        uint8 santaBumps;
        uint8 r;
        uint8 n;
        bool playerAsleep;
        uint8[4] santaItems;
    }

    /// @dev Decoded / known result of a shot or ejection.
    struct Outcome {
        bool isRock; // value as fired (after any flip)
        bool flipped; // original = isRock != flipped
        bool atSanta;
        uint64 seed; // next round seed when this was the last snowball
    }

    mapping(address player => Game) internal games;

    // ================================================================ player actions

    /// @notice Creates or resets the caller's game and opens the SETUP reveal of the round-1 seed.
    ///         Resetting a match in play emits GameOver(player, false) first.
    ///         Reverts `WrongPhase` while the caller's SETUP reveal is pending, until SETUP_REROLL_DELAY has passed.
    function startGame() external {
        Game storage g = games[msg.sender];
        if (
            g.phase == Phase.PENDING_REVEAL &&
            g.pendingKind == PendingKind.SETUP &&
            block.timestamp < g.setupSince + SETUP_REROLL_DELAY
        ) revert WrongPhase();
        // abandoning a match in play is a recorded forfeit; still allowed while pending (relayer-stall escape hatch)
        if (g.phase == Phase.AWAIT_PLAYER || g.phase == Phase.PENDING_REVEAL) emit GameOver(msg.sender, false);
        uint64 nonce = g.nonce;
        delete games[msg.sender];
        g.nonce = nonce + 1;
        g.setupSince = uint64(block.timestamp);
        emit GameStarted(msg.sender);
        _openReveal(g, msg.sender, PendingKind.SETUP, new bytes32[](0), true);
    }

    /// @notice Fires the cannon at Santa (`atSanta`) or at yourself, after applying queued instant items.
    function fire(uint8[] calldata slots, bool atSanta) external {
        Game storage g = _playerTurn();
        _applyQueued(g, slots);
        if (!g.nextKnown) {
            g.atSanta = atSanta;
            g.aimPublic = true;
            g.santaMode = SantaMode.NONE;
            if (_openExchange(g, msg.sender)) return;
        }
        _shoot(g, msg.sender, PendingKind.FIRE, atSanta, SantaMode.NONE);
    }

    /// @notice Applies queued items, then lets the caller user-decrypt the chambered snowball. Turn continues.
    function useGoggles(uint8[] calldata slots, uint8 gogglesSlot) external {
        Game storage g = _playerTurn();
        _applyQueued(g, slots);
        _take(g.playerItems, gogglesSlot, Item.GOGGLES);
        if (g.nextKnown) revert ItemNotUsable(); // nothing secret to see
        emit ItemUsed(msg.sender, Actor.PLAYER, uint8(Item.GOGGLES), gogglesSlot);
        FHE.allow(g.next, msg.sender);
        emit GogglesUsed(msg.sender, Actor.PLAYER, FHE.toBytes32(g.next));
    }

    /// @notice Applies queued items, then ejects the chambered snowball publicly (not a shot). Turn continues.
    function useHairDryer(uint8[] calldata slots, uint8 dryerSlot) external {
        Game storage g = _playerTurn();
        _applyQueued(g, slots);
        _take(g.playerItems, dryerSlot, Item.HAIR_DRYER);
        emit ItemUsed(msg.sender, Actor.PLAYER, uint8(Item.HAIR_DRYER), dryerSlot);
        _shoot(g, msg.sender, PendingKind.EJECT, false, SantaMode.NONE);
    }

    /// @notice Verifies the KMS proof for `player`'s pending reveal and applies it. Callable by anyone.
    /// @param expectedNonce `getGame(player).nonce` read with the pending handles; guards racing resolvers.
    function resolve(address player, uint64 expectedNonce, bytes calldata clear, bytes calldata proof) external {
        Game storage g = games[player];
        if (expectedNonce != g.nonce) revert StaleNonce();
        if (g.phase != Phase.PENDING_REVEAL) revert NoPendingReveal();
        FHE.checkSignatures(g.pendingHandles, clear, proof);
        delete g.pendingHandles; // replay protection
        PendingKind kind = g.pendingKind;
        g.pendingKind = PendingKind.NONE;

        if (kind == PendingKind.SETUP) {
            g.nonce++;
            _loadRound(g, player, abi.decode(clear, (uint64)));
            _startTurn(g, player);
        } else if (kind == PendingKind.EXCHANGE) {
            _resolveExchange(g, player, clear);
        } else {
            _apply(g, player, kind, _decode(g, clear));
        }
    }

    // ================================================================ views

    function getGame(address player) external view returns (GameView memory) {
        Game storage g = games[player];
        return GameView({
            playerBumps: g.playerBumps,
            santaBumps: g.santaBumps,
            remaining: g.remaining,
            remainingRocks: g.remainingRocks,
            round: g.round,
            playerItems: g.playerItems,
            santaItems: g.santaItems,
            playerAsleep: g.playerAsleep,
            santaAsleep: g.santaAsleep,
            mittenArmed: g.mittenArmed,
            flippedPublic: g.flippedPublic,
            nextKnown: g.nextKnown,
            nextKnownIsRock: g.nextKnownIsRock,
            turn: g.turn,
            phase: g.phase,
            pendingKind: g.pendingKind,
            pendingActor: g.pendingActor,
            santaMode: g.santaMode,
            pendingAtSanta: g.atSanta,
            nonce: g.nonce
        });
    }

    function getPendingHandles(address player) external view returns (bytes32[] memory) {
        return games[player].pendingHandles;
    }

    /// @notice Handle of the chambered snowball; zero when it is known (plaintext) or there is none.
    function getNextHandle(address player) external view returns (bytes32) {
        Game storage g = games[player];
        if (g.nextKnown || g.remaining == 0 || g.phase == Phase.OVER) return bytes32(0);
        return FHE.toBytes32(g.next);
    }

    /// @notice While an EXCHANGE is pending: Santa's public reply plan if the player's shot is revealed rock / snow.
    function planReply(address player, bool playerShotRock) external view returns (ReplyPlan memory) {
        Game storage g = games[player];
        ReplyPlan memory none;
        if (g.pendingKind != PendingKind.EXCHANGE) return none;
        (Table memory t, bool acts) = _branch(g, playerShotRock);
        return acts ? _plan(t) : none;
    }

    /// @notice Public round derivation; the client rules port must match it bit-for-bit.
    function deriveRound(
        uint64 seed,
        uint8 round
    ) public pure returns (uint8 n, uint8 r, uint8[2] memory playerDeal, uint8[2] memory santaDeal) {
        uint256 h = uint256(keccak256(abi.encode(seed, round)));
        n = uint8(2 + (h % 5)); // 2..6 snowballs a round (owner, 2026-12-11: shorter rounds)
        r = uint8(1 + ((h >> 8) % (n - 1)));
        for (uint256 i; i < ITEMS_PER_ROUND; ++i) {
            playerDeal[i] = uint8((h >> (16 + 8 * i)) % 6) + 1;
            santaDeal[i] = uint8((h >> (32 + 8 * i)) % 6) + 1;
        }
    }

    /// @notice 8-bit rock threshold ceil(r*256/n); only meaningful for 0 < r < n.
    function drawThreshold(uint8 r, uint8 n) public pure returns (uint8) {
        return uint8((uint256(r) * 256 + n - 1) / n);
    }

    // ================================================================ internal: turn flow

    function _playerTurn() internal view returns (Game storage g) {
        g = games[msg.sender];
        if (g.phase != Phase.AWAIT_PLAYER) revert WrongPhase();
        if (g.turn != Actor.PLAYER) revert NotYourTurn();
    }

    /// @dev Fires or ejects the chambered snowball with a public aim. Known snowballs apply in this tx, except the
    ///      last one, which waits for the next round's seed.
    function _shoot(Game storage g, address player, PendingKind kind, bool atSanta, SantaMode mode) internal {
        g.atSanta = atSanta;
        g.aimPublic = kind == PendingKind.FIRE;
        g.santaMode = mode;
        if (g.nextKnown) {
            if (g.remaining > 1) {
                _apply(g, player, kind, Outcome(g.nextKnownIsRock, g.flippedPublic, atSanta, 0));
            } else {
                _openReveal(g, player, kind, new bytes32[](0), true);
            }
        } else {
            bytes32[] memory hs = new bytes32[](1);
            hs[0] = FHE.toBytes32(g.next);
            _openReveal(g, player, kind, hs, false);
        }
    }

    /// @dev Marks `handles` (ebools) + a fresh seed when `withSeed` publicly decryptable and waits for resolve.
    function _openReveal(
        Game storage g,
        address player,
        PendingKind kind,
        bytes32[] memory handles,
        bool withSeed
    ) internal {
        for (uint256 i; i < handles.length; ++i) {
            FHE.makePubliclyDecryptable(ebool.wrap(handles[i]));
            g.pendingHandles.push(handles[i]);
        }
        if (withSeed) {
            euint64 seed = FHE.randEuint64();
            FHE.allowThis(seed);
            FHE.makePubliclyDecryptable(seed);
            g.pendingHandles.push(FHE.toBytes32(seed));
        }
        g.pendingKind = kind;
        g.pendingActor = g.turn;
        g.phase = Phase.PENDING_REVEAL;
        emit RevealPending(player, g.nonce, kind, g.turn, g.santaMode, g.aimPublic, g.atSanta, g.pendingHandles);
    }

    /// @dev Decodes the verified clear values per the pending layout.
    function _decode(Game storage g, bytes calldata clear) internal view returns (Outcome memory o) {
        o.atSanta = g.atSanta;
        o.flipped = g.flippedPublic;
        if (g.nextKnown) {
            // only the last snowball of a round is pending while known: the batch is [seed]
            o.isRock = g.nextKnownIsRock;
            o.seed = abi.decode(clear, (uint64));
        } else if (g.santaMode == SantaMode.COIN || g.santaMode == SantaMode.PEEK_CARROT) {
            bool second;
            (o.isRock, second) = abi.decode(clear, (bool, bool));
            if (g.santaMode == SantaMode.COIN) o.atSanta = !second; // coin true -> aim at the player
            else o.flipped = second; // flipEnc: Santa's carrot turned a plain into a rock
        } else {
            o.isRock = abi.decode(clear, (bool));
            if (g.santaMode == SantaMode.PEEK) o.atSanta = !o.isRock; // policy: aim at the player iff rock
        }
    }

    /// @dev Applies a shot/ejection: pool, damage, KO, turn, reload or next draw, then Santa if it is his turn.
    function _apply(Game storage g, address player, PendingKind kind, Outcome memory o) internal {
        if (!_applyShot(g, player, kind, o)) _continue(g, player, o.seed);
    }

    /// @dev Pool, damage, KO and turn for one shot/ejection. Returns true when the match ended.
    function _applyShot(Game storage g, address player, PendingKind kind, Outcome memory o) internal returns (bool) {
        g.nonce++;
        Actor actor = g.turn;
        _settleSantaItems(g, player, o);
        g.remaining--;
        if (o.isRock != o.flipped) g.remainingRocks--; // pool tracks the original value
        g.flippedPublic = false;
        g.nextKnown = false;
        g.santaMode = SantaMode.NONE;
        g.aimPublic = false;
        g.atSanta = false;

        if (kind == PendingKind.FIRE) {
            uint8 damage = o.isRock ? (g.mittenArmed ? 2 : 1) : 0;
            g.mittenArmed = false; // consumed by the fired shot, wasted on plain
            emit Resolved(player, g.nonce, kind, actor, o.atSanta, o.isRock, damage);
            if (damage > 0 && _bump(g, player, !o.atSanta, damage)) return true;
            _passTurn(g, actor, o.atSanta == (actor == Actor.SANTA) && !o.isRock);
        } else {
            emit Resolved(player, g.nonce, kind, actor, false, o.isRock, 0);
        }
        return false;
    }

    /// @dev After the shots of a tx: reload or draw the next chambered snowball, then whoever's turn it is.
    function _continue(Game storage g, address player, uint64 seed) internal {
        if (g.remaining == 0) _loadRound(g, player, seed);
        else _drawNext(g);
        _startTurn(g, player);
    }

    function _startTurn(Game storage g, address player) internal {
        g.phase = Phase.AWAIT_PLAYER;
        if (g.turn == Actor.SANTA) _santaTurn(g, player);
    }

    /// @dev Adds bumps (clamped to MAX_BUMPS). Returns true and ends the match on KO.
    function _bump(Game storage g, address player, bool targetIsPlayer, uint8 damage) internal returns (bool ko) {
        uint8 b = (targetIsPlayer ? g.playerBumps : g.santaBumps) + damage;
        if (b > MAX_BUMPS) b = MAX_BUMPS;
        if (targetIsPlayer) g.playerBumps = b;
        else g.santaBumps = b;
        emit BumpsChanged(player, g.playerBumps, g.santaBumps);
        if (b == MAX_BUMPS) {
            g.phase = Phase.OVER;
            emit GameOver(player, !targetIsPlayer);
            return true;
        }
    }

    /// @dev Self-shot plain keeps the turn. Otherwise it passes, unless the opponent sleeps (skip + wake).
    function _passTurn(Game storage g, Actor actor, bool keep) internal {
        if (keep) return;
        if (actor == Actor.PLAYER) {
            if (g.santaAsleep) g.santaAsleep = false;
            else g.turn = Actor.SANTA;
        } else {
            if (g.playerAsleep) g.playerAsleep = false;
            else g.turn = Actor.PLAYER;
        }
    }

    // ================================================================ internal: items

    /// @dev Instant items queued by the client, applied in click order before the chain action.
    function _applyQueued(Game storage g, uint8[] calldata slots) internal {
        for (uint256 i; i < slots.length; ++i) {
            uint8 s = slots[i];
            if (s >= MAX_ITEM_SLOTS || g.playerItems[s] == 0) revert BadSlot();
            Item item = Item(g.playerItems[s]);
            g.playerItems[s] = 0;
            if (item == Item.COMPRESS) {
                if (g.playerBumps > 0) {
                    g.playerBumps--;
                    emit BumpsChanged(msg.sender, g.playerBumps, g.santaBumps);
                }
            } else if (item == Item.CARROT) {
                _flip(g);
                g.flippedPublic = !g.flippedPublic;
            } else if (item == Item.MUSIC_BOX) {
                if (g.santaAsleep) revert ItemNotUsable();
                g.santaAsleep = true;
                emit Asleep(msg.sender, Actor.SANTA);
            } else if (item == Item.MITTEN) {
                if (g.mittenArmed) revert ItemNotUsable();
                g.mittenArmed = true;
            } else {
                revert ItemNotUsable(); // Goggles / Hair Dryer have their own tx
            }
            emit ItemUsed(msg.sender, Actor.PLAYER, uint8(item), s);
        }
    }

    /// @dev Swaps the chambered snowball's content without revealing it.
    function _flip(Game storage g) internal {
        if (g.nextKnown) {
            g.nextKnownIsRock = !g.nextKnownIsRock;
        } else {
            g.next = FHE.not(g.next);
            FHE.allowThis(g.next);
        }
    }

    /// @dev Consumes `want` from `slot`: BadSlot when out of range or empty, ItemNotUsable when another item.
    function _take(uint8[4] storage items, uint8 slot, Item want) internal {
        if (slot >= MAX_ITEM_SLOTS || items[slot] == 0) revert BadSlot();
        if (items[slot] != uint8(want)) revert ItemNotUsable();
        items[slot] = 0;
    }

    // ================================================================ internal: v2 exchange

    /// @dev Player fires an encrypted snowball: precompute Santa's reply for both outcomes of that shot, so one
    ///      public-decrypt batch reveals the shot and the reply. Returns false when Santa cannot reply in either
    ///      branch (asleep, KO, or self-shot snow + KO), leaving the plain FIRE path.
    function _openExchange(Game storage g, address player) internal returns (bool) {
        (ReplyPlan memory pR, ReplyPlan memory pS, ebool k) = _prepareReply(g);
        if (!pR.acts && !pS.acts) return false;
        (ebool fired, ebool aux, bool hasAux) = _replyHandles(g.next, k, pR, pS);
        g.exAux = hasAux;
        g.exSeed = g.remaining == 2; // Santa's reply would fire the last snowball
        g.exActs = (pR.acts ? 1 : 0) | (pS.acts ? 2 : 0);
        bytes32[] memory hs = new bytes32[](hasAux ? 3 : 2);
        hs[0] = FHE.toBytes32(g.next);
        hs[1] = FHE.toBytes32(FHE.allowThis(fired));
        if (hasAux) hs[2] = FHE.toBytes32(FHE.allowThis(aux));
        _openReveal(g, player, PendingKind.EXCHANGE, hs, g.exSeed);
        return true;
    }

    /// @dev Both branch plans, and Santa's snowball K for the branch pool (one random byte; the 16-bit threshold is
    ///      selected by the player's hidden shot; thresholds 0 / 256 make certain pools exact).
    function _prepareReply(Game storage g) internal returns (ReplyPlan memory pR, ReplyPlan memory pS, ebool k) {
        (Table memory tR, bool aR) = _branch(g, true);
        (Table memory tS, bool aS) = _branch(g, false);
        if (!aR && !aS) return (pR, pS, k);
        pR = _plan(tR);
        pS = _plan(tS);
        pR.acts = aR;
        pS.acts = aS;
        euint16 x = FHE.asEuint16(FHE.randEuint8());
        if (aR && aS) {
            k = FHE.lt(x, FHE.select(g.next, FHE.asEuint16(_thr16(tR)), FHE.asEuint16(_thr16(tS))));
        } else {
            k = FHE.lt(x, aR ? _thr16(tR) : _thr16(tS));
        }
    }

    /// @dev Candidate reply handles, each computed once per tx.
    struct ReplyHandles {
        ebool k; // Santa's snowball (PEEK / BLIND / certain fire it as is)
        ebool rock; // PEEK_CARROT fires K or true (always rock)
        ebool notK; // PEEK_CARROT flipEnc
        ebool coin; // COIN aim
    }

    /// @dev santaShell (as fired) and aux (coin or flipEnc) per branch, merged with FHE.select on the player's shot.
    function _replyHandles(
        ebool shot,
        ebool k,
        ReplyPlan memory pR,
        ReplyPlan memory pS
    ) internal returns (ebool fired, ebool aux, bool hasAux) {
        ReplyHandles memory h = ReplyHandles(k, k, k, k);
        if (_uses(pR, SantaMode.PEEK_CARROT) || _uses(pS, SantaMode.PEEK_CARROT)) {
            h.rock = FHE.or(k, true);
            h.notK = FHE.not(k);
        }
        if (_uses(pR, SantaMode.COIN) || _uses(pS, SantaMode.COIN)) h.coin = FHE.randEbool();
        fired = _pick(shot, pR.acts, pS.acts, _firedOf(h, pR), _firedOf(h, pS));
        bool xR = _uses(pR, SantaMode.COIN) || _uses(pR, SantaMode.PEEK_CARROT);
        bool xS = _uses(pS, SantaMode.COIN) || _uses(pS, SantaMode.PEEK_CARROT);
        hasAux = xR || xS;
        if (hasAux) aux = _pick(shot, xR, xS, _auxOf(h, pR), _auxOf(h, pS));
    }

    function _uses(ReplyPlan memory p, SantaMode mode) internal pure returns (bool) {
        return p.acts && p.mode == mode;
    }

    function _firedOf(ReplyHandles memory h, ReplyPlan memory p) internal pure returns (ebool) {
        return p.mode == SantaMode.PEEK_CARROT ? h.rock : h.k;
    }

    function _auxOf(ReplyHandles memory h, ReplyPlan memory p) internal pure returns (ebool) {
        return p.mode == SantaMode.COIN ? h.coin : h.notK;
    }

    /// @dev select(shot, hR, hS), skipping branches that do not need the value.
    function _pick(ebool shot, bool useR, bool useS, ebool hR, ebool hS) internal returns (ebool) {
        if (!useS || ebool.unwrap(hR) == ebool.unwrap(hS)) return hR;
        if (!useR) return hS;
        return FHE.select(shot, hR, hS);
    }

    /// @dev Applies the player's shot, then Santa's precomputed reply (if his branch acted), then continues.
    function _resolveExchange(Game storage g, address player, bytes calldata clear) internal {
        bool rock1;
        bool fired;
        bool aux;
        uint64 seed;
        if (g.exAux && g.exSeed) (rock1, fired, aux, seed) = abi.decode(clear, (bool, bool, bool, uint64));
        else if (g.exAux) (rock1, fired, aux) = abi.decode(clear, (bool, bool, bool));
        else if (g.exSeed) (rock1, fired, seed) = abi.decode(clear, (bool, bool, uint64));
        else (rock1, fired) = abi.decode(clear, (bool, bool));
        bool acted = (g.exActs & (rock1 ? 1 : 2)) != 0;
        g.exAux = false;
        g.exSeed = false;
        g.exActs = 0;

        if (_applyShot(g, player, PendingKind.FIRE, Outcome(rock1, g.flippedPublic, g.atSanta, 0))) return;
        if (acted && g.turn == Actor.SANTA && _santaReply(g, player, fired, aux)) return;
        _continue(g, player, seed);
    }

    /// @dev Santa's reply from the revealed values; the plan is recomputed from the same public state as at fire.
    function _santaReply(Game storage g, address player, bool fired, bool aux) internal returns (bool) {
        ReplyPlan memory p = _plan(_table(g));
        for (uint8 i; i < p.heals; ++i) {
            _santaUse(g, player, Item.COMPRESS);
            g.santaBumps--;
            emit BumpsChanged(player, g.playerBumps, g.santaBumps);
        }
        if (p.lullaby) {
            _santaUse(g, player, Item.MUSIC_BOX);
            g.playerAsleep = true;
            emit Asleep(player, Actor.PLAYER);
        }
        if (p.mode == SantaMode.PEEK || p.mode == SantaMode.PEEK_CARROT) _santaUse(g, player, Item.GOGGLES);
        if (p.mitten) _santaMitten(g, player);
        Outcome memory o = Outcome(fired, false, p.atSanta, 0);
        if (p.mode == SantaMode.PEEK) {
            o.atSanta = !fired; // aim at the player iff rock
            if (p.mittenConditional && fired) _santaMitten(g, player);
        } else if (p.mode == SantaMode.COIN) {
            o.atSanta = !aux; // coin true -> aim at the player
        } else if (p.mode == SantaMode.PEEK_CARROT) {
            o.flipped = aux;
            if (aux) _santaUse(g, player, Item.CARROT);
        }
        return _applyShot(g, player, PendingKind.FIRE, o);
    }

    /// @dev Public state after the pending player shot in one branch; `acts` = the turn reaches an awake Santa.
    function _branch(Game storage g, bool rock) internal view returns (Table memory t, bool acts) {
        uint8 damage = rock ? (g.mittenArmed ? 2 : 1) : 0;
        t.n = g.remaining - 1;
        t.r = g.remainingRocks - ((rock != g.flippedPublic) ? 1 : 0);
        t.playerBumps = g.playerBumps + (g.atSanta ? 0 : damage);
        t.santaBumps = g.santaBumps + (g.atSanta ? damage : 0);
        t.playerAsleep = g.playerAsleep;
        t.santaItems = g.santaItems;
        acts =
            t.playerBumps < MAX_BUMPS &&
            t.santaBumps < MAX_BUMPS &&
            !g.santaAsleep &&
            (g.atSanta || rock); // self-shot snow keeps the turn
    }

    function _table(Game storage g) internal view returns (Table memory t) {
        t = Table(g.playerBumps, g.santaBumps, g.remainingRocks, g.remaining, g.playerAsleep, g.santaItems);
    }

    /// @dev GDD 7.2 decisions in plaintext, without the Hair Dryer (it would need its own reveal mid-reply).
    function _plan(Table memory t) internal pure returns (ReplyPlan memory p) {
        uint8 compresses;
        for (uint256 i; i < MAX_ITEM_SLOTS; ++i) if (t.santaItems[i] == uint8(Item.COMPRESS)) compresses++;
        bool mitten = _has(t.santaItems, Item.MITTEN);
        p.acts = true;
        p.heals = compresses < t.santaBumps ? compresses : t.santaBumps;
        p.lullaby = !t.playerAsleep && _has(t.santaItems, Item.MUSIC_BOX);
        p.aimPublic = true;
        p.mode = SantaMode.BLIND;
        if (t.r == 0 || t.r == t.n) {
            p.atSanta = t.r == 0;
            p.mitten = mitten && t.r != 0;
        } else if (_has(t.santaItems, Item.GOGGLES)) {
            if (_has(t.santaItems, Item.CARROT)) {
                p.mode = SantaMode.PEEK_CARROT;
                p.mitten = mitten;
            } else {
                p.mode = SantaMode.PEEK;
                p.aimPublic = false;
                p.mittenConditional = mitten;
            }
        } else if (2 * uint256(t.r) > t.n) {
            p.mitten = mitten;
        } else if (2 * uint256(t.r) < t.n) {
            p.atSanta = true;
        } else {
            p.mode = SantaMode.COIN;
            p.aimPublic = false;
        }
    }

    function _has(uint8[4] memory items, Item item) internal pure returns (bool) {
        for (uint256 i; i < MAX_ITEM_SLOTS; ++i) if (items[i] == uint8(item)) return true;
        return false;
    }

    /// @dev ceil(r*256/n) on 16 bits: 0 = never rock, 256 = always rock.
    function _thr16(Table memory t) internal pure returns (uint16) {
        return uint16((uint256(t.r) * 256 + t.n - 1) / t.n);
    }

    // ================================================================ internal: Santa

    /// @dev Santa's action-set (GDD 7.2); always ends with a FIRE or EJECT (pending, or applied in-tx when known).
    function _santaTurn(Game storage g, address player) internal virtual {
        // 1. heal while useful
        while (g.santaBumps > 0 && _santaUse(g, player, Item.COMPRESS)) {
            g.santaBumps--;
            emit BumpsChanged(player, g.playerBumps, g.santaBumps);
        }
        // 2. lullaby
        if (!g.playerAsleep && _santaUse(g, player, Item.MUSIC_BOX)) {
            g.playerAsleep = true;
            emit Asleep(player, Actor.PLAYER);
        }
        // 3. certain outcomes (p == 1 or p == 0)
        if (g.nextKnown) {
            if (g.nextKnownIsRock) _santaMitten(g, player);
            _shoot(g, player, PendingKind.FIRE, !g.nextKnownIsRock, SantaMode.BLIND);
            return;
        }
        // 4a. peek
        if (_santaUse(g, player, Item.GOGGLES)) {
            emit GogglesUsed(player, Actor.SANTA, FHE.toBytes32(g.next));
            _santaPeek(g, player);
            return;
        }
        uint256 r = g.remainingRocks;
        uint256 n = g.remaining;
        // 4b. hair dryer when 0.4 <= p <= 0.6
        if (5 * r >= 2 * n && 5 * r <= 3 * n && _santaUse(g, player, Item.HAIR_DRYER)) {
            _shoot(g, player, PendingKind.EJECT, false, SantaMode.NONE);
            return;
        }
        // 4c. blind
        if (2 * r > n) {
            _santaMitten(g, player);
            _shoot(g, player, PendingKind.FIRE, false, SantaMode.BLIND);
        } else if (2 * r < n) {
            _shoot(g, player, PendingKind.FIRE, true, SantaMode.BLIND);
        } else {
            ebool coin = FHE.randEbool();
            FHE.allowThis(coin);
            _santaSecretShot(g, player, SantaMode.COIN, g.next, coin, false);
        }
    }

    /// @dev Santa knows K = next only inside FHE. Policy "aim at the player iff rock" collapses to revealing K.
    function _santaPeek(Game storage g, address player) internal {
        if (_findSanta(g, Item.CARROT) != NO_SLOT) {
            // next' = K or true (always rock), flipEnc = not K. Aim is public: the player.
            ebool flip = FHE.not(g.next);
            ebool rock = FHE.or(g.next, true);
            FHE.allowThis(flip);
            FHE.allowThis(rock);
            g.next = rock;
            _santaMitten(g, player);
            _santaSecretShot(g, player, SantaMode.PEEK_CARROT, rock, flip, true);
        } else {
            g.santaMittenConditional = _findSanta(g, Item.MITTEN) != NO_SLOT;
            _santaSecretShot(g, player, SantaMode.PEEK, g.next, g.next, false);
        }
    }

    /// @dev Opens a FIRE reveal whose layout depends on `mode` ([K], [next, coin] or [next', flipEnc]).
    function _santaSecretShot(
        Game storage g,
        address player,
        SantaMode mode,
        ebool first,
        ebool second,
        bool aimAtPlayer
    ) internal {
        g.santaMode = mode;
        g.aimPublic = aimAtPlayer;
        g.atSanta = false;
        bool two = mode != SantaMode.PEEK;
        bytes32[] memory hs = new bytes32[](two ? 2 : 1);
        hs[0] = FHE.toBytes32(first);
        if (two) hs[1] = FHE.toBytes32(second);
        _openReveal(g, player, PendingKind.FIRE, hs, false);
    }

    /// @dev Resolve-side Santa items: conditional mitten iff rock (PEEK), carrot iff flipped (PEEK_CARROT).
    function _settleSantaItems(Game storage g, address player, Outcome memory o) internal {
        if (g.santaMode == SantaMode.PEEK && g.santaMittenConditional && o.isRock) {
            _santaUse(g, player, Item.MITTEN);
            g.mittenArmed = true;
        } else if (g.santaMode == SantaMode.PEEK_CARROT && o.flipped) {
            _santaUse(g, player, Item.CARROT);
        }
        g.santaMittenConditional = false;
    }

    function _santaMitten(Game storage g, address player) internal {
        if (!g.mittenArmed && _santaUse(g, player, Item.MITTEN)) g.mittenArmed = true;
    }

    /// @dev Consumes Santa's first `item`; returns false when he has none.
    function _santaUse(Game storage g, address player, Item item) internal returns (bool) {
        uint8 s = _findSanta(g, item);
        if (s == NO_SLOT) return false;
        g.santaItems[s] = 0;
        emit ItemUsed(player, Actor.SANTA, uint8(item), s);
        return true;
    }

    function _findSanta(Game storage g, Item item) internal view returns (uint8) {
        for (uint8 i; i < MAX_ITEM_SLOTS; ++i) {
            if (g.santaItems[i] == uint8(item)) return i;
        }
        return NO_SLOT;
    }

    // ================================================================ internal: draw and rounds

    /// @dev Eager draw at the start of every turn. Certain outcomes stay plaintext.
    function _drawNext(Game storage g) internal {
        uint8 r = g.remainingRocks;
        uint8 n = g.remaining;
        if (r == 0 || r == n) {
            g.nextKnown = true;
            g.nextKnownIsRock = r == n;
        } else {
            g.nextKnown = false;
            g.next = _drawValue(r, n);
        }
    }

    /// @dev P(rock) = r/n on a 256-step scale, 0 < r < n.
    function _drawValue(uint8 r, uint8 n) internal returns (ebool b) {
        b = FHE.lt(FHE.randEuint8(), drawThreshold(r, n));
        FHE.allowThis(b);
    }

    function _loadRound(Game storage g, address player, uint64 seed) internal {
        uint8 round = g.round + 1;
        (uint8 n, uint8 r, uint8[2] memory pDeal, uint8[2] memory sDeal) = deriveRound(seed, round);
        g.round = round;
        g.remaining = n;
        g.remainingRocks = r;
        for (uint256 i; i < ITEMS_PER_ROUND; ++i) {
            _deal(g.playerItems, pDeal[i]);
            _deal(g.santaItems, sDeal[i]);
        }
        g.playerAsleep = false;
        g.santaAsleep = false;
        g.turn = Actor.PLAYER;
        _drawNext(g);
        emit RoundLoaded(player, round, n, r, g.playerItems, g.santaItems);
    }

    /// @dev Puts `item` into the first empty slot; discarded when all slots are full.
    function _deal(uint8[4] storage slots, uint8 item) private {
        for (uint256 i; i < MAX_ITEM_SLOTS; ++i) {
            if (slots[i] == 0) {
                slots[i] = item;
                return;
            }
        }
    }
}
