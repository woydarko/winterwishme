// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Frozen interface for WinterWishMe (lead-owned; see docs/superpowers/plans/2026-12-07-winter-wish-me.md)
/// @notice The contracts workstream copies this file to contracts/contracts/IWinterWishMe.sol and implements it.
///         client/src/chain/abi.ts mirrors it with viem parseAbi. Change only via the lead.
interface IWinterWishMe {
    enum Item { NONE, GOGGLES, COMPRESS, CARROT, HAIR_DRYER, MUSIC_BOX, MITTEN }
    enum Phase { IDLE, AWAIT_PLAYER, PENDING_REVEAL, OVER }
    enum PendingKind { NONE, SETUP, FIRE, EJECT }
    enum Actor { PLAYER, SANTA }
    enum SantaMode { NONE, BLIND, COIN, PEEK, PEEK_CARROT }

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
        bool mittenArmed;      // player's public mitten armed for the next fired shot
        bool flippedPublic;    // player's carrot applied to the chambered snowball
        bool nextKnown;        // chambered snowball is certain (r==0 or r==n): plaintext, no FHE handle
        bool nextKnownIsRock;  // value when nextKnown
        Actor turn;
        Phase phase;
        PendingKind pendingKind;
        Actor pendingActor;
        SantaMode santaMode;
        bool pendingAtSanta;   // target of the pending shot when the aim is public
        uint64 nonce;          // increments on startGame and on every applied outcome (incl. certain shots resolved inside an action tx); never resets
    }

    event GameStarted(address indexed player);
    event RoundLoaded(address indexed player, uint8 round, uint8 n, uint8 r, uint8[4] playerItems, uint8[4] santaItems);
    event ItemUsed(address indexed player, Actor actor, uint8 item, uint8 slot);
    event GogglesUsed(address indexed player, Actor actor, bytes32 handle);
    event RevealPending(address indexed player, uint64 nonce, PendingKind kind, Actor actor, SantaMode mode, bool aimPublic, bool atSanta, bytes32[] handles);
    event Resolved(address indexed player, uint64 nonce, PendingKind kind, Actor actor, bool targetIsSanta, bool isRock, uint8 damage);
    event Asleep(address indexed player, Actor actor);
    event BumpsChanged(address indexed player, uint8 playerBumps, uint8 santaBumps);
    event GameOver(address indexed player, bool playerWon);

    error WrongPhase();
    error NotYourTurn();
    error BadSlot();
    error NoPendingReveal();
    error ItemNotUsable();
    error StaleNonce();

    function startGame() external;
    function useGoggles(uint8[] calldata slots, uint8 gogglesSlot) external;
    function useHairDryer(uint8[] calldata slots, uint8 dryerSlot) external;
    function fire(uint8[] calldata slots, bool atSanta) external;
    /// @dev Reverts StaleNonce() before checkSignatures when expectedNonce != current nonce.
    function resolve(address player, uint64 expectedNonce, bytes calldata clear, bytes calldata proof) external;
    function getGame(address player) external view returns (GameView memory);
    function getPendingHandles(address player) external view returns (bytes32[] memory);
    /// @dev Handle of the chambered snowball (bytes32(0) when nextKnown or none).
    function getNextHandle(address player) external view returns (bytes32);
}
