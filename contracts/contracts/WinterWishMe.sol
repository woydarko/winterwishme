// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IWinterWishMe} from "./IWinterWishMe.sol";

/// @title Winter Wish Me
/// @notice Snowball-cannon duel against Santa. The chambered snowball, Santa's peeks, coin flips and round seeds
///         are FHE handles; reveals are KMS-signed and verified on-chain with FHE.checkSignatures.
contract WinterWishMe is IWinterWishMe, ZamaEthereumConfig {
    uint8 public constant MAX_BUMPS = 4;
    uint8 public constant MAX_ITEM_SLOTS = 4;
    uint8 public constant ITEMS_PER_ROUND = 2;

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
    function startGame() external {
        Game storage g = games[msg.sender];
        uint64 nonce = g.nonce;
        delete games[msg.sender];
        g.nonce = nonce + 1;
        emit GameStarted(msg.sender);
        _openReveal(g, msg.sender, PendingKind.SETUP, new bytes32[](0), true);
    }

    /// @notice Fires the cannon at Santa (`atSanta`) or at yourself, after applying queued instant items.
    function fire(uint8[] calldata slots, bool atSanta) external {
        Game storage g = _playerTurn();
        _applyQueued(g, slots);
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
        } else {
            _apply(g, player, kind, _decode(g, clear));
        }
    }

    // ================================================================ views

    function getGame(address player) external view returns (GameView memory v) {
        Game storage g = games[player];
        v = GameView({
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

    /// @notice Public round derivation; the client rules port must match it bit-for-bit.
    function deriveRound(
        uint64 seed,
        uint8 round
    ) public pure returns (uint8 n, uint8 r, uint8[2] memory playerDeal, uint8[2] memory santaDeal) {
        uint256 h = uint256(keccak256(abi.encode(seed, round)));
        n = uint8(2 + (h % 7));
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
        } else {
            o.isRock = abi.decode(clear, (bool));
        }
    }

    /// @dev Applies a shot/ejection: pool, damage, KO, turn, reload or next draw, then Santa if it is his turn.
    function _apply(Game storage g, address player, PendingKind kind, Outcome memory o) internal {
        g.nonce++;
        Actor actor = g.turn;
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
            if (damage > 0 && _bump(g, player, !o.atSanta, damage)) return;
            _passTurn(g, actor, o.atSanta == (actor == Actor.SANTA) && !o.isRock);
        } else {
            emit Resolved(player, g.nonce, kind, actor, false, o.isRock, 0);
        }

        if (g.remaining == 0) _loadRound(g, player, o.seed);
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

    // ================================================================ internal: Santa

    /// @dev Santa's action-set; ends with a FIRE or EJECT (pending, or applied in-tx when known).
    function _santaTurn(Game storage g, address player) internal virtual {
        _shoot(g, player, PendingKind.FIRE, false, SantaMode.BLIND);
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
