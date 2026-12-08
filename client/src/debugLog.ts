// Always-on session recorder: the last ~2000 things the game did (events, clips, loops, cues, banners, txs, decrypts,
// input lock), in memory and mirrored to sessionStorage so a reload keeps them. Menu > "Copy debug log" exports it.
// Never record keys, proofs or tx arguments: names, hashes, handles, nonces and timings only.
import type { ChainPort, FhePort } from './chain/chainBackend';
import type { SceneAPI } from './scene/types';

export type LogKind = 'event' | 'clip' | 'loopStart' | 'loopStop' | 'cue' | 'banner' | 'tx' | 'decrypt' | 'input';
export interface LogEntry { t: number; kind: LogKind; name: string; id?: string | number; extra?: unknown }
export type Rec = (kind: LogKind, name: string, id?: string | number, extra?: unknown) => void;

const MAX = 2000;
const KEY = 'wwm.debugLog';

export function createRecorder(storage: Pick<Storage, 'getItem' | 'setItem'> | null = globalThis.sessionStorage ?? null, now = () => performance.now()) {
  const t0 = now();
  let buf: LogEntry[] = [];
  try { buf = JSON.parse(storage?.getItem(KEY) ?? '[]'); } catch { /* start fresh */ }
  let pending = false;
  const flush = () => { pending = false; try { storage?.setItem(KEY, JSON.stringify(buf)); } catch { /* quota: memory copy still works */ } };
  const rec: Rec = (kind, name, id, extra) => {
    const e: LogEntry = { t: Math.round(now() - t0), kind, name };
    if (id !== undefined) e.id = id;
    if (extra !== undefined) e.extra = extra;
    buf.push(e);
    if (buf.length > MAX) buf.splice(0, buf.length - MAX);
    if (!pending) { pending = true; setTimeout(flush, 500); }
  };
  rec('input', 'session start'); // entries before this one come from an earlier page load (t restarts at 0)
  return {
    rec,
    entries: () => [...buf],
    dump: () => JSON.stringify({ app: 'winter-wish-me', at: new Date().toISOString(), userAgent: globalThis.navigator?.userAgent, entries: buf }, null, 1),
  };
}
export type Recorder = ReturnType<typeof createRecorder>;

/** Scene calls as the director makes them: clips, loops (with their stop), table syncs, and the scene's cues. */
export function traceScene(scene: SceneAPI, rec: Rec): SceneAPI {
  scene.onCue?.((cue) => rec('cue', cue));
  return {
    ...scene,
    setTable: (t) => { rec('clip', 'setTable', undefined, { pb: t.playerBumps, sb: t.santaBumps, n: t.remaining, r: t.remainingRocks }); scene.setTable(t); },
    play: async (clip, o) => {
      rec('clip', clip, undefined, o);
      await scene.play(clip, o);
      rec('clip', `${clip}:end`);
    },
    loop: (id, o) => {
      rec('loopStart', id);
      const stop = scene.loop(id, o);
      return () => { rec('loopStop', id); stop(); };
    },
  };
}

/** Chain port with tx sent / mined / reverted / failed; no arguments (resolve carries the KMS proof). */
export function traceChain(chain: ChainPort, rec: Rec): ChainPort {
  return {
    ...chain,
    async send(fn, args) {
      try {
        const hash = await chain.send(fn, args);
        rec('tx', `${fn} sent`, hash);
        return hash;
      } catch (e) {
        rec('tx', `${fn} failed`, undefined, { message: String((e as Error)?.message ?? e).slice(0, 160) });
        throw e;
      }
    },
    async wait(hash) {
      const r = await chain.wait(hash);
      rec('tx', r.status === 'success' ? 'mined' : 'reverted', hash, { events: r.events.map((e) => e.eventName) });
      return r;
    },
  };
}

/** Decrypt start / end with duration and handle count (handles are public; clear values and proofs are not logged). */
export function traceFhe(fhe: FhePort, rec: Rec): FhePort {
  const timed = async <T>(name: string, n: number, f: () => Promise<T>) => {
    const t = performance.now();
    rec('decrypt', `${name} start`, undefined, { handles: n });
    try {
      const r = await f();
      rec('decrypt', `${name} end`, undefined, { ms: Math.round(performance.now() - t) });
      return r;
    } catch (e) {
      rec('decrypt', `${name} failed`, undefined, { ms: Math.round(performance.now() - t), message: String((e as Error)?.message ?? e).slice(0, 160) });
      throw e;
    }
  };
  return {
    decryptPublic: (handles) => timed('public', handles.length, () => fhe.decryptPublic(handles)),
    decryptUser: (handle) => timed('user', 1, () => fhe.decryptUser(handle)),
  };
}

/** Copies the log to the clipboard and downloads it as a .json file. */
export async function exportLog(r: Recorder) {
  const text = r.dump();
  await navigator.clipboard?.writeText(text).catch(() => {});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = `winterwishme-debug-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
