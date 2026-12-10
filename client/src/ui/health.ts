// Gingerbread health (owner): 4 per side. A rock turns one gray; a Snow Compress brings one back.
// Player row at the bottom centre, Santa's row beside his head. Persistent DOM so the gray/heal transitions play once.
import type { SceneAPI } from '../scene/types';
import type { Store } from '../store';
import { MAX_BUMPS } from '../game/rules';

export const cookie = (lost = false) => `<span class="gb${lost ? ' lost' : ''}"><img src="/assets/ui/gingerbread.webp" alt=""></span>`;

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
    // Right of his head; else left of it; else under his chin: whichever stays on screen and off the HUD columns.
    const gap = window.innerHeight * 0.07, w = santa.el.offsetWidth;
    const edge = (side: string, fallback: number) => {
      const r = document.querySelector(`.hud .col.${side}`)?.getBoundingClientRect();
      return r && r.width && p.y < r.bottom + 24 ? (side === 'right' ? r.left - 8 : r.right + 8) : fallback;
    };
    let x = p.x + gap, y = p.y;
    if (x + w > edge('right', window.innerWidth - 8)) x = p.x - gap - w;
    if (x < edge('left', 8)) { x = p.x - w / 2; y = p.y + gap * 2.2; }
    santa.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translateY(-50%)`;
  };
  follow();
}
