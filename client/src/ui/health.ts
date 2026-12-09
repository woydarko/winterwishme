// Gingerbread health (owner): 4 per side. A rock turns one gray; a Snow Compress brings one back.
// Player row at the bottom centre, Santa's row beside his head. Persistent DOM so the gray/heal transitions play once.
import type { SceneAPI } from '../scene/types';
import type { Store } from '../store';
import { MAX_BUMPS } from '../game/rules';

const COOKIE = `<path class="dough" d="M20 2a8 8 0 0 1 6.2 13L35 17.5a4 4 0 0 1-.6 7.9L28 25l2.2 16.6a4 4 0 0 1-7.6 2.2L20 35l-2.6 8.8a4 4 0 0 1-7.6-2.2L12 25l-6.4.4a4 4 0 0 1-.6-7.9l8.8-2.5A8 8 0 0 1 20 2z"/>
  <path class="icing" d="M6 21.4l2-1.6 2 1.6M30 21.4l2-1.6 2 1.6M13.4 39l1.8 1.4 1.8-1.4M23 39l1.8 1.4 1.8-1.4M16.6 12.4q3.4 2.6 6.8 0"/>
  <circle class="eye" cx="17" cy="8.6" r="1.2"/><circle class="eye" cx="23" cy="8.6" r="1.2"/>
  <circle class="button" cx="20" cy="20" r="1.5"/><circle class="button" cx="20" cy="25.5" r="1.5"/>`;
export const cookie = (lost = false) => `<span class="gb${lost ? ' lost' : ''}"><svg viewBox="0 0 40 48" aria-hidden="true">${COOKIE}</svg></span>`;

function row(cls: string, label: string) {
  const el = document.createElement('div');
  el.className = `health ${cls}`;
  el.setAttribute('role', 'img');
  el.innerHTML = `<span class="who">${label}</span>${cookie().repeat(MAX_BUMPS)}<span class="zz" hidden>Zzz</span>`;
  let shown = -1;
  return {
    el,
    set(bumps: number, asleep: boolean) {
      const left = MAX_BUMPS - bumps;
      el.setAttribute('aria-label', `${label}: ${left} of ${MAX_BUMPS} gingerbread left`);
      el.querySelector<HTMLElement>('.zz')!.hidden = !asleep;
      if (left === shown) return;
      el.querySelectorAll('.gb').forEach((g, i) => {
        const lost = i >= left;
        if (lost === g.classList.contains('lost')) return;
        g.classList.toggle('lost', lost);
        g.classList.toggle('healed', !lost && shown >= 0); // heal pop only for a cookie that comes back mid-match
      });
      shown = left;
    },
    reset() { shown = -1; el.querySelectorAll('.gb').forEach((g) => g.classList.remove('lost', 'healed')); },
  };
}

export function mountHealth(root: HTMLElement, store: Store, scene: SceneAPI) {
  const player = row('player', 'You');
  const santa = row('santa', 'Santa');
  root.append(player.el, santa.el);
  let visible = false;
  player.el.hidden = santa.el.hidden = true; // until a match shows a table

  store.subscribe((s) => {
    // Same numbers the scene shows (director): a cookie breaks on the impact frame.
    const v = s.display ?? store.shown();
    visible = !!v && v.phase !== 'IDLE';
    player.el.hidden = santa.el.hidden = !visible;
    if (!v) { player.reset(); santa.reset(); return; }
    player.set(v.playerBumps, v.playerAsleep);
    santa.set(v.santaBumps, v.santaAsleep);
  });

  // Santa's row follows his head on screen (idle sway, hits, KO fall).
  const follow = () => {
    requestAnimationFrame(follow);
    const p = visible && scene.santaHeadScreen?.();
    if (!p) return;
    santa.el.style.transform = `translate(${Math.round(p.x + window.innerHeight * 0.07)}px, ${Math.round(p.y)}px) translateY(-50%)`;
  };
  follow();
}
