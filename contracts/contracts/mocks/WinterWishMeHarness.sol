// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {FHE, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {WinterWishMe} from "../WinterWishMe.sol";

/// @notice Test-only harness: forces deterministic table states. Never deployed outside tests.
contract WinterWishMeHarness is WinterWishMe {
    bytes32[] private drawn;

    /// @dev Puts `player` at the start of their turn with the given pool, items and bumps (eager draw included).
    function setState(
        address player,
        uint8 n,
        uint8 r,
        uint8[4] calldata playerItems,
        uint8[4] calldata santaItems,
        uint8 playerBumps,
        uint8 santaBumps
    ) external {
        Game storage g = games[player];
        delete g.pendingHandles;
        g.round = g.round == 0 ? 1 : g.round;
        g.remaining = n;
        g.remainingRocks = r;
        g.playerItems = playerItems;
        g.santaItems = santaItems;
        g.playerBumps = playerBumps;
        g.santaBumps = santaBumps;
        g.playerAsleep = false;
        g.santaAsleep = false;
        g.flippedPublic = false;
        g.mittenArmed = false;
        g.santaMode = SantaMode.NONE;
        g.santaMittenConditional = false;
        g.aimPublic = false;
        g.atSanta = false;
        g.turn = Actor.PLAYER;
        g.phase = Phase.AWAIT_PLAYER;
        g.pendingKind = PendingKind.NONE;
        _drawNext(g);
    }

    /// @dev Replaces an encrypted chambered snowball with a chosen value (pool must be uncertain).
    function forceNext(address player, bool isRock) external {
        Game storage g = games[player];
        require(!g.nextKnown, "known");
        g.next = FHE.asEbool(isRock);
        FHE.allowThis(g.next);
    }

    function setAsleep(address player, bool playerAsleep, bool santaAsleep) external {
        games[player].playerAsleep = playerAsleep;
        games[player].santaAsleep = santaAsleep;
    }

    /// @dev Runs Santa's action-set from the current state (turn = SANTA).
    function santaAct(address player) external {
        Game storage g = games[player];
        g.turn = Actor.SANTA;
        _startTurn(g, player);
    }

    /// @dev Draws `k` snowballs from a (r, n) pool, 0 < r < n, and makes them public.
    function drawMany(uint8 r, uint8 n, uint256 k) external {
        delete drawn;
        for (uint256 i; i < k; ++i) {
            ebool b = _drawValue(r, n);
            FHE.makePubliclyDecryptable(b);
            drawn.push(FHE.toBytes32(b));
        }
    }

    function getDrawn() external view returns (bytes32[] memory) {
        return drawn;
    }
}
