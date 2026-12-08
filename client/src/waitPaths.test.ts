// Every path that runs while a chain wait is open (owner: "kadang di ulang ulang dan error"): the real ChainBackend on a
// fake port, through connect() into the real store + director on a fake scene. Each must keep the one suspense
// presentation of the wait and show every fact exactly once.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './game/types';
import { createChainBackend, type RawGame } from './chain/chainBackend';
import { createStore } from './store';
import { createDirector } from './director';
import { connect } from './controller';
import { fakeChain, fakeScene, findDuplicates, H, memStorage, PLAYER } from './testkit';

function rig(over: Partial<RawGame> = {}) {
  const f = fakeChain(over);
  const b = createChainBackend({ chain: f.chain, fhe: f.fhe, player: PLAYER, storage: memStorage() });
  const { scene, log } = fakeScene();
  const store = createStore();
  const director = createDirector(scene, { overlay: store.optimistic, land: store.land, onShow: store.show, minSuspenseMs: 0 });
  const events: GameEvent[] = [];
  b.onEvent((e) => events.push(e));
  connect(b, { store, director });
  const count = (s: string) => log.filter((l) => l === s).length;
  const timed = () => log.map((s, t) => ({ t: t * 2000, s })); // findDuplicates wants times; one entry = 2 s keeps the hold check out of the way
  return { f, b, log, store, director, events, count, issues: () => findDuplicates(timed()) };
}
/** Player fire whose reveal (plain at Santa, his turn next) is pending at nonce 5 after the fire receipt. */
const firePending = (f: ReturnType<typeof fakeChain>) => {
  f.onWait['0xfire'] = () => { f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: true }, [H(0)], [true]); return []; };
  f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, nonce: 6n, santaBumps: 1 }); return []; };
};

describe('waits on chain: one presentation, each fact once', () => {
  it('decrypt fails (relayer), the toast Resume finishes the same wait: the fuse keeps burning, no restart', async () => {
    const r = rig();
    await r.b.resume();
    firePending(r.f);
    let calls = 0;
    const decrypt = r.f.fhe.decryptPublic;
    r.f.fhe.decryptPublic = async (h) => { if (++calls === 1) throw new Error('relayer: failed to fetch'); return decrypt(h); };
    await expect(r.b.fire([], true)).rejects.toThrow();
    await r.director.idle();
    expect(r.log.filter((l) => l.endsWith('B02_fuse'))).toEqual(['loop:B02_fuse']); // still burning under the toast
    await r.b.resume();
    await r.director.idle();
    expect(r.log.filter((l) => l.endsWith('B02_fuse'))).toEqual(['loop:B02_fuse', 'stop:B02_fuse']);
    expect(r.count('play:B03_fire:santa')).toBe(1);
    expect(r.events.filter((e) => e.type === 'waiting')).toHaveLength(1);
    expect(r.issues()).toEqual([]);
  });

  it('the receipt wait fails after the reveal was shown; Resume does not show it again', async () => {
    const r = rig();
    await r.b.resume();
    firePending(r.f);
    let fails = true;
    const wait = r.f.chain.wait;
    r.f.chain.wait = async (h) => { if (h === '0xresolve' && fails) { fails = false; throw new Error('fetch failed'); } return wait(h); };
    r.f.onSend.resolve = () => '0xresolve';
    // Santa moves next (plain at him), so the backend waits for this receipt inline
    r.f.pending({}, [H(0)], [false]);
    r.f.onWait['0xfire'] = () => { r.f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: true }, [H(0)], [false]); return []; };
    await expect(r.b.fire([], true)).rejects.toThrow();
    await r.b.resume();
    await r.director.idle();
    expect(r.count('play:B03_fire:santa')).toBe(1);
    expect(r.store.get().ledger).toHaveLength(1);
    expect(r.issues()).toEqual([]);
  });

  it('StaleNonce (someone else resolved first): one reveal, one fuse', async () => {
    const r = rig();
    r.f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: false }, [H(0)], [false]);
    r.f.onSend.resolve = () => { Object.assign(r.f.raw, { phase: 1, nonce: 6n }); throw new Error('reverted: StaleNonce()'); };
    await r.b.resume();
    await r.director.idle();
    expect(r.log.filter((l) => /B02_fuse|B03_fire/.test(l))).toEqual(['loop:B02_fuse', 'stop:B02_fuse', 'play:B03_fire:player']);
    expect(r.issues()).toEqual([]);
  });

  it('receipt disagrees with the prediction: corrected by state only, the reload clip does not replay', async () => {
    const r = rig({ remaining: 1, remainingRocks: 0 });
    await r.b.resume();
    r.f.onWait['0xfire'] = () => { r.f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: false }, [H(0), H(5)], [false, 42n]); return []; };
    r.f.onWait['0xresolve'] = () => {
      Object.assign(r.f.raw, { phase: 1, round: 2, remaining: 9, remainingRocks: 9, nonce: 6n });
      return [{ eventName: 'RoundLoaded', args: { round: 2, n: 9, r: 9, playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0] } }];
    };
    await r.b.fire([], false);
    await r.b.settled();
    await r.director.idle();
    expect(r.count('play:B05_reload')).toBe(1);
    expect(r.store.get().display).toMatchObject({ remaining: 9, remainingRocks: 9 }); // the correction reached the HUD
    expect(r.issues()).toEqual([]);
  });

  it('v1 Santa turn after an exchange reply: a new wait for his shot, nothing replayed', async () => {
    const r = rig({ remaining: 5, remainingRocks: 3, playerItems: [0, 0, 0, 0], santaItems: [5, 0, 0, 0] });
    await r.b.resume();
    r.f.onWait['0xfire'] = () => { r.f.pending({ pendingKind: 4, pendingActor: 0, pendingAtSanta: true }, [H(0, 1), H(0, 2)], [false, true]); return []; };
    r.f.onWait['0xresolve'] = () => {
      r.f.onWait['0xresolve'] = () => { Object.assign(r.f.raw, { phase: 1, turn: 0, nonce: 9n }); return []; };
      r.f.pending({ turn: 1, pendingKind: 2, pendingActor: 1, santaMode: 1, pendingAtSanta: true, nonce: 7n, remaining: 3 }, [H(0, 3)], [false]);
      return [{ eventName: 'Resolved', args: { nonce: 6n, kind: 2, actor: 0, targetIsSanta: true, isRock: false, damage: 0 } },
        { eventName: 'ItemUsed', args: { actor: 1, item: 5, slot: 0 } }, { eventName: 'Asleep', args: { actor: 0 } },
        { eventName: 'Resolved', args: { nonce: 7n, kind: 2, actor: 1, targetIsSanta: false, isRock: true, damage: 1 } }];
    };
    await r.b.fire([], true);
    await r.director.idle();
    expect(r.log.filter((l) => l.startsWith('play:B03_fire') || l === 'play:A03_santaUseItem'))
      .toEqual(['play:B03_fire:santa', 'play:A03_santaUseItem', 'play:B03_fire:player', 'play:B03_fire:santa']);
    expect(r.issues()).toEqual([]);
  });

  it('Goggles: a slow user decrypt (ACL lag retries) keeps one fog loop and shows one peek', async () => {
    const r = rig();
    await r.b.resume();
    let release!: (v: boolean) => void;
    r.f.fhe.decryptUser = () => new Promise((res) => { release = res; });
    const done = r.b.useGoggles([], 0);
    for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 0));
    r.director.handle({ type: 'state', view: r.store.get().view! }); // an unrelated refresh while the decrypt retries
    release(true);
    await done;
    await r.b.resume(); // and a Resume afterwards: the saved peek is not shown again
    await r.director.idle();
    expect(r.log.filter((l) => /C07_gogglesFog|C09/.test(l))).toEqual(['loop:C07_gogglesFog', 'stop:C07_gogglesFog', 'play:C09_gogglesReveal']);
    expect(r.issues()).toEqual([]);
  });

  it('the action tx never reaches the chain (queue / funds): the wait ends, nothing stays burning', async () => {
    const r = rig();
    await r.b.resume();
    r.f.onSend.fire = () => { throw new Error('insufficient funds for gas'); };
    await expect(r.b.fire([], true)).rejects.toThrow();
    await r.director.idle();
    expect(r.log.filter((l) => l.endsWith('B02_fuse'))).toEqual(['loop:B02_fuse', 'stop:B02_fuse']);
    expect(r.store.get().ledger).toHaveLength(0);
  });
});
