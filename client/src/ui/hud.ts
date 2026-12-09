// Gameplay HUD overlay. Rebuilt from the store on every change; all values are numbers or fixed copy.
import type { ItemId } from '../game/types';
import type { Controller } from '../controller';
import type { SceneAPI } from '../scene/types';
import type { Store, UiState } from '../store';
import { ITEMS, itemIcon } from './items';

function slot(item: ItemId, i: number, why: string | null) {
  if (!item) return `<button class="slot empty" disabled aria-label="Slot ${i + 1}: empty"><kbd>${i + 1}</kbd><span>empty</span></button>`;
  const it = ITEMS[item as Exclude<ItemId, 0>];
  const tip = `${it.effect} ${why ? `(${why})` : ''}`;
  return `<button class="slot" data-slot="${i}" ${why ? 'aria-disabled="true"' : ''} title="${it.flavor}" aria-label="${it.name}. ${tip}">
    <kbd>${i + 1}</kbd>${itemIcon(item, 'slot-icon')}<span class="name">${it.name}</span><span class="tip">${tip}<em>${it.flavor}</em></span></button>`;
}

export function mountHud(root: HTMLElement, store: Store, ctl: Controller, opts: { onLedger(): void; onMenu(): void }) {
  const el = document.createElement('div');
  el.className = 'hud';
  el.hidden = true;
  root.append(el);

  let shown = '';
  function render(s: UiState) {
    // Numbers as the scene shows them (director), so the slate changes on its impact / reload frame. Health: ui/health.ts.
    const v = s.display ?? store.shown();
    el.hidden = !v || v.phase === 'IDLE';
    if (!v) return;
    const tray = store.tray();
    const mine = ctl.canAct();
    const plain = v.remaining - v.remainingRocks;
    const queued = s.queue.map((i) => ITEMS[s.view!.playerItems[i] as Exclude<ItemId, 0>]?.name).filter(Boolean);
    // Two slim side columns keep the table, trays, cannon, Santa and the first-person mittens clear (owner playtest).
    const html = `
      <div class="col left">
      <section class="slate" aria-label="Cannon">
        <h2>Round ${v.round}</h2>
        <p class="counts"><span class="rock" aria-hidden="true"></span>${v.remainingRocks} rock${v.remainingRocks === 1 ? '' : 's'}
          <span class="snow" aria-hidden="true"></span>${plain} snow</p>
      </section>
      <section class="me" aria-label="Your items">
        <h2>Your items</h2>
        ${v.mittenArmed ? '<p class="armed">Weight on: next rock hits for 2</p>' : ''}
        ${v.flipped ? '<p class="armed">Carrot used: next snowball is swapped</p>' : ''}
        ${s.peek !== null ? `<p class="peek">Next one: <strong>${s.peek ? 'ROCK' : 'snow'}</strong> (only you see this)</p>` : ''}
        <div class="tray" role="group" aria-label="Your items">${tray.map((it, i) => slot(it, i, mine ? ctl.blocked(i) : 'Not your turn')).join('')}</div>
        ${queued.length ? `<p class="queued">Goes with your shot: ${queued.join(', ')}</p>` : ''}
      </section>
      </div>
      <div class="col right">
      <div class="corner"><button data-ledger>Ledger <kbd>L</kbd></button><button data-menu>Menu <kbd>Esc</kbd></button></div>
      <section class="aim" aria-label="Shoot">
        <button class="fire santa" data-fire="santa" ${mine ? '' : 'disabled'}>Shoot Santa <kbd>S</kbd></button>
        <button class="fire self" data-fire="self" ${mine ? '' : 'disabled'}>Shoot myself <kbd>M</kbd></button>
      </section>
      </div>
      <p class="ticker" role="status" aria-live="polite">${s.status}</p>`;
    // The store changes many times per shot; rebuild the DOM only when the HUD actually changed (no re-parse, no
    // re-decoded icons, hover tooltips stay open).
    if (html !== shown) el.innerHTML = shown = html;
  }

  el.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    if (t.dataset.slot) void ctl.useItem(Number(t.dataset.slot));
    else if (t.dataset.fire) void ctl.fire(t.dataset.fire === 'santa');
    else if ('ledger' in t.dataset) opts.onLedger();
    else if ('menu' in t.dataset) opts.onMenu();
  });
  store.subscribe(render);
  render(store.get());
  return el;
}

/** Tooltip for items hovered in the 3D scene (SceneAPI.onItemHover, optional). */
export function mountSceneTip(root: HTMLElement, store: Store, scene: SceneAPI) {
  const tip = document.createElement('div');
  tip.className = 'scene-tip';
  tip.hidden = true;
  root.append(tip);
  scene.onItemHover?.((side, slot, screen) => {
    const item = side === 'player' ? store.tray()[slot] : store.get().view?.santaItems[slot];
    if (!screen || !item) { tip.hidden = true; return; }
    const it = ITEMS[item as Exclude<ItemId, 0>];
    tip.innerHTML = `${itemIcon(item, 'tip-icon')}<strong>${side === 'santa' ? "Santa's " : ''}${it.name}</strong><span>${it.effect}</span><em>${it.flavor}</em>`;
    tip.style.left = `${screen.x + 14}px`;
    tip.style.top = `${screen.y + 14}px`;
    tip.hidden = false;
  });
}
