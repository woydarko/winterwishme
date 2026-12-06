// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Winter Wish Me
/// @notice Snowball-cannon duel against Santa. Every hidden value (next snowball, Santa's peek, coin flips,
///         round seeds) is an FHE handle; reveals are KMS-signed and verified with FHE.checkSignatures.
contract WinterWishMe is ZamaEthereumConfig {
    // ---------------------------------------------------------------- constants
    uint8 public constant MAX_BUMPS = 4;
    uint8 public constant MAX_ITEM_SLOTS = 4;
    uint8 public constant ITEMS_PER_ROUND = 2;

    // ---------------------------------------------------------------- types
    enum Item {
        NONE,
        GOGGLES,
        COMPRESS,
        CARROT,
        HAIR_DRYER,
        MUSIC_BOX,
        MITTEN
    }
    enum Phase {
        IDLE,
        AWAIT_PLAYER,
        PENDING_REVEAL,
        OVER
    }
    enum PendingKind {
        NONE,
        SETUP,
        FIRE,
        EJECT
    }
    enum Actor {
        PLAYER,
        SANTA
    }
    enum SantaMode {
        NONE,
        BLIND,
        COIN,
        PEEK,
        PEEK_CARROT
    }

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
        bool nextDrawn;
        ebool next; // chambered snowball, true = rock
        bool flippedPublic; // player's Carrot flipped the chambered snowball
        bool mittenArmed; // public mitten for the next fired shot
        SantaMode santaMode;
        bool santaMittenConditional; // Santa's mitten applies iff the peeked snowball is revealed rock
        bool seedPending; // reveal batch ends with the next round's seed
        bool targetIsPlayer; // public aim of the pending shot (unused for PEEK / COIN)
        Actor turn;
        Phase phase;
        PendingKind pendingKind;
        Actor pendingActor;
        bytes32[] pendingHandles;
        uint64 nonce;
    }

    struct GameView {
        uint8 playerBumps;
        uint8 santaBumps;
        uint8 remaining;
        uint8 remainingRocks;
        uint8 round;
        uint8[4] playerItems;
        uint8[4] santaItems;
        bool playerAsleep;
        bool santaAsleep;
        Actor turn;
        Phase phase;
        PendingKind pendingKind;
        Actor pendingActor;
        SantaMode santaMode;
        bool targetIsPlayer;
        bool mittenArmed;
        bool santaMittenConditional;
        bool nextDrawn;
        uint64 nonce;
    }

    mapping(address player => Game) internal games;

    // ---------------------------------------------------------------- events
    event GameStarted(address indexed player);
    event RoundLoaded(address indexed player, uint8 round, uint8 n, uint8 r, uint8[4] playerItems, uint8[4] santaItems);
    event RevealPending(address indexed player, PendingKind kind, Actor actor, bytes32[] handles);

    // ---------------------------------------------------------------- errors
    error WrongPhase();
    error NotYourTurn();
    error BadSlot();
    error NoPendingReveal();
    error ItemNotUsable();

    // ---------------------------------------------------------------- external
    /// @notice Creates or resets the caller's game and opens the SETUP reveal of the round-1 seed.
    function startGame() external {
        Game storage g = games[msg.sender];
        uint64 nonce = g.nonce;
        delete games[msg.sender];
        g.nonce = nonce + 1;

        euint64 seed = FHE.randEuint64();
        FHE.allowThis(seed);
        FHE.makePubliclyDecryptable(seed);
        g.pendingHandles.push(FHE.toBytes32(seed));
        g.pendingKind = PendingKind.SETUP;
        g.phase = Phase.PENDING_REVEAL;

        emit GameStarted(msg.sender);
        emit RevealPending(msg.sender, PendingKind.SETUP, Actor.PLAYER, g.pendingHandles);
    }

    /// @notice Verifies the KMS proof for `player`'s pending reveal and applies it. Callable by anyone.
    function resolve(address player, bytes calldata clear, bytes calldata proof) external {
        Game storage g = games[player];
        if (g.phase != Phase.PENDING_REVEAL) revert NoPendingReveal();
        FHE.checkSignatures(g.pendingHandles, clear, proof);
        delete g.pendingHandles; // replay protection
        PendingKind kind = g.pendingKind;
        g.pendingKind = PendingKind.NONE;
        g.nonce++;

        if (kind == PendingKind.SETUP) {
            _loadRound(g, player, abi.decode(clear, (uint64)));
            g.phase = Phase.AWAIT_PLAYER;
        }
    }

    // ---------------------------------------------------------------- views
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
            turn: g.turn,
            phase: g.phase,
            pendingKind: g.pendingKind,
            pendingActor: g.pendingActor,
            santaMode: g.santaMode,
            targetIsPlayer: g.targetIsPlayer,
            mittenArmed: g.mittenArmed,
            santaMittenConditional: g.santaMittenConditional,
            nextDrawn: g.nextDrawn,
            nonce: g.nonce
        });
    }

    function getPendingHandles(address player) external view returns (bytes32[] memory) {
        return games[player].pendingHandles;
    }

    /// @notice Handle of the chambered snowball (zero if not drawn). Player-decryptable only after Goggles.
    function getNextHandle(address player) external view returns (bytes32) {
        Game storage g = games[player];
        return g.nextDrawn ? FHE.toBytes32(g.next) : bytes32(0);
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

    // ---------------------------------------------------------------- internal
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
