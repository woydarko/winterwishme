// Lead-owned mirror of shared/IWinterWishMe.sol. Do not edit in workstreams.
import { parseAbi } from 'viem';

export const winterWishMeAbi = parseAbi([
  'struct GameView { uint8 playerBumps; uint8 santaBumps; uint8 remaining; uint8 remainingRocks; uint8 round; uint8[4] playerItems; uint8[4] santaItems; bool playerAsleep; bool santaAsleep; bool mittenArmed; bool flippedPublic; bool nextKnown; bool nextKnownIsRock; uint8 turn; uint8 phase; uint8 pendingKind; uint8 pendingActor; uint8 santaMode; bool pendingAtSanta; uint64 nonce; }',
  'struct ReplyPlan { bool acts; uint8 heals; bool lullaby; uint8 mode; bool aimPublic; bool atSanta; bool mitten; bool mittenConditional; }',
  'event GameStarted(address indexed player)',
  'event RoundLoaded(address indexed player, uint8 round, uint8 n, uint8 r, uint8[4] playerItems, uint8[4] santaItems)',
  'event ItemUsed(address indexed player, uint8 actor, uint8 item, uint8 slot)',
  'event GogglesUsed(address indexed player, uint8 actor, bytes32 handle)',
  'event RevealPending(address indexed player, uint64 nonce, uint8 kind, uint8 actor, uint8 mode, bool aimPublic, bool atSanta, bytes32[] handles)',
  'event Resolved(address indexed player, uint64 nonce, uint8 kind, uint8 actor, bool targetIsSanta, bool isRock, uint8 damage)',
  'event Asleep(address indexed player, uint8 actor)',
  'event BumpsChanged(address indexed player, uint8 playerBumps, uint8 santaBumps)',
  'event GameOver(address indexed player, bool playerWon)',
  'error WrongPhase()',
  'error NotYourTurn()',
  'error BadSlot()',
  'error NoPendingReveal()',
  'error ItemNotUsable()',
  'error StaleNonce()',
  'function startGame()',
  'function useGoggles(uint8[] slots, uint8 gogglesSlot)',
  'function useHairDryer(uint8[] slots, uint8 dryerSlot)',
  'function fire(uint8[] slots, bool atSanta)',
  'function resolve(address player, uint64 expectedNonce, bytes clear, bytes proof)',
  'function getGame(address player) view returns (GameView)',
  'function getPendingHandles(address player) view returns (bytes32[])',
  'function getNextHandle(address player) view returns (bytes32)',
  'function planReply(address player, bool playerShotRock) view returns (ReplyPlan)',
]);

/** Filled by the lead after the Sepolia deploy (K1b/K6). */
export const WWM_ADDRESS_SEPOLIA = '0x0000000000000000000000000000000000000000' as const;
