// Full-screen panels: title, how to play, pause menu, game over.
import type { ItemId } from '../game/types';
import { ITEMS, itemIcon } from './items';
import { cookie } from './health';
export interface Panel { el: HTMLElement; close(): void }

export function panel(root: HTMLElement, cls: string, html: string): Panel {
  const el = document.createElement('div');
  el.className = `panel ${cls}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="card">${html}</div>`;
  root.append(el);
  el.querySelector<HTMLElement>('button, a')?.focus();
  return { el, close: () => el.remove() };
}

const on = (p: Panel, sel: string, fn: () => void) =>
  p.el.querySelector(sel)?.addEventListener('click', fn);

export function showTitle(root: HTMLElement, o: { chainReady: boolean; onChain(): void; onPractice(): void; onHowTo(): void }) {
  // Main menu: buttons on the left, the live scene (Santa idling at the table) on the right (scene.setMenuView).
  const p = panel(root, 'title', `
    <span class="rope l" aria-hidden="true"></span><span class="rope r" aria-hidden="true"></span>
    <h1 class="title-logo"><img src="/assets/ui/logo.webp" alt="Winter Wish Me"></h1>
    <nav class="menu-buttons">
      <button class="primary" data-chain ${o.chainReady ? '' : 'disabled'}>Play on Sepolia</button>
      <button data-practice>Practice</button>
      <button data-howto>How to play</button>
    </nav>
    <p class="fine">${o.chainReady ? 'Sepolia needs a wallet with a little test ETH.' : "Sepolia isn't ready yet. Try Practice."}
      Practice runs in your browser only.</p>`);
  p.el.insertAdjacentHTML('beforeend', '<div class="baubles" aria-hidden="true"><i></i><i></i><i></i></div>');
  on(p, '[data-chain]', () => { p.close(); o.onChain(); });
  on(p, '[data-practice]', () => { p.close(); o.onPractice(); });
  on(p, '[data-howto]', o.onHowTo);
  return p;
}

const ROCK = '<i class="ico rock" aria-label="rock"></i>';
const SNOW = '<i class="ico snow" aria-label="snow"></i>';
const LOCK = '<img class="lock" src="/assets/ui/lock.webp" alt="">';
const outcome = (ico: string, text: string) => `<li>${ico}<span>${text}</span></li>`;

// How to play (owner: clear, simple words, a picture on every card, every item explained with its 3D model).
const CARDS: [string, () => string][] = [
  ['The goal', () => `
    <div class="hero versus">
      <div class="side"><span class="tag">You</span><div class="cookies">${cookie().repeat(4)}</div></div>
      <span class="vs">VS</span>
      <div class="side"><span class="tag">Santa</span><div class="cookies">${cookie().repeat(3)}${cookie(true)}</div></div>
    </div>
    <p>You and Santa each have <strong>4 gingerbread</strong>.</p>
    <p>Get hit by a rock and one gingerbread turns gray. Turn all of Santa's gray to win!</p>`],
  ['The cannon', () => `
    <div class="hero balls">${'<i class="ico mystery">?</i>'.repeat(7)}</div>
    <div class="hero slate-demo">${ROCK} 3 rocks <span class="dot"></span> ${SNOW} 4 snow</div>
    <p>The cannon is loaded with <strong>rocks</strong> and <strong>snowballs</strong> in a secret order.</p>
    <p>The board on the table shows how many of each are left, but never which one is next. Empty cannon? It reloads.</p>`],
  ['Your turn', () => `
    <p>Pick who to shoot:</p>
    <div class="choices">
      <div class="choice"><h3>Shoot Santa <kbd>S</kbd></h3><ul>
        ${outcome(ROCK, 'Santa loses 1 gingerbread')}${outcome(SNOW, 'Nothing happens')}</ul>
        <p class="after">Then it's Santa's turn.</p></div>
      <div class="choice"><h3>Shoot yourself <kbd>M</kbd></h3><ul>
        ${outcome(ROCK, 'You lose 1 gingerbread, turn over')}${outcome(SNOW, 'Safe! Shoot again')}</ul>
        <p class="after">Good when most are snow.</p></div>
    </div>`],
  ['Items', () => `
    <p>Use items <strong>before</strong> you shoot. Click one on the table or press <kbd>1</kbd>-<kbd>4</kbd>. Santa has items too!</p>
    <div class="item-grid">${Object.entries(ITEMS).map(([id, it]) => `
      <div class="item-card"><div class="icon-well">${itemIcon(Number(id) as Exclude<ItemId, 0>)}</div>
        <div><h3>${it.name}</h3><p>${it.effect}</p></div></div>`).join('')}
    </div>`],
  ['Fair play', () => `
    <div class="hero">${LOCK}</div>
    <p>The snowball order is <strong>locked</strong> (encrypted) on the blockchain with Zama. Nobody can peek, not you and not Santa.</p>
    <p>After every shot, open the <strong>Ledger</strong> <kbd>L</kbd> to see the proof.</p>`],
];

export function showHowTo(root: HTMLElement, onDone: () => void) {
  let i = 0;
  const p = panel(root, 'howto', '<div class="howto-body"></div>');
  const body = p.el.querySelector<HTMLElement>('.howto-body')!;
  const draw = () => {
    const [h, card] = CARDS[i];
    const last = i === CARDS.length - 1;
    body.innerHTML = `<h2>${h}</h2><div class="howto-text">${card()}</div>
      <div class="howto-nav">
        <button data-back ${i ? '' : 'disabled'}>Back</button>
        <span class="page-dots" aria-label="Page ${i + 1} of ${CARDS.length}">${CARDS.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</span>
        <button class="primary" data-next>${last ? "Let's play!" : 'Next'}</button>
      </div>`;
    body.querySelector<HTMLElement>('[data-next]')!.focus();
  };
  body.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if ('back' in b.dataset) { i = Math.max(0, i - 1); return draw(); }
    if ('next' in b.dataset && i < CARDS.length - 1) { i++; return draw(); }
    p.close();
    onDone();
  });
  draw();
  return p;
}

export function showMenu(root: HTMLElement, o: { reducedMotion: boolean; muted: boolean; onMotion(on: boolean): void; onMute(on: boolean): void; onHowTo(): void; onQuit(): void; onDebugLog?(): void }) {
  const p = panel(root, 'menu', `
    <h2>Paused</h2>
    <label><input type="checkbox" data-motion ${o.reducedMotion ? 'checked' : ''}> Less screen shake</label>
    <label><input type="checkbox" data-mute ${o.muted ? 'checked' : ''}> Mute</label>
    <div class="row"><button class="primary" data-resume>Resume</button>
    <button data-howto>How to play</button><button class="link" data-quit>Quit to menu</button></div>
    ${o.onDebugLog ? '<p class="fine"><button class="link" data-debuglog>Copy debug log</button> <span data-debugmsg role="status"></span></p>' : ''}`);
  p.el.querySelector<HTMLInputElement>('[data-motion]')!.addEventListener('change', (e) => o.onMotion((e.target as HTMLInputElement).checked));
  p.el.querySelector<HTMLInputElement>('[data-mute]')!.addEventListener('change', (e) => o.onMute((e.target as HTMLInputElement).checked));
  on(p, '[data-resume]', p.close);
  on(p, '[data-howto]', () => { p.close(); o.onHowTo(); });
  on(p, '[data-quit]', () => { p.close(); o.onQuit(); });
  if (o.onDebugLog) on(p, '[data-debuglog]', () => { o.onDebugLog!(); p.el.querySelector('[data-debugmsg]')!.textContent = 'Copied.'; });
  return p;
}

export function showGameOver(root: HTMLElement, o: { playerWon: boolean; onLedger(): void; onAgain(): void; cashOut?: () => void }) {
  const p = panel(root, `over${o.playerWon ? ' won' : ''}`, `
    <h2>${o.playerWon ? 'You win!' : 'Santa wins.'}</h2>
    <p>${o.playerWon ? 'Santa is out cold. Merry Christmas!' : 'All your gingerbread is gone. Try again?'}</p>
    <div class="row"><button class="primary" data-again>Play again</button>
    <button data-ledger>See the ledger</button>${o.cashOut ? '<button class="link" data-cash>Cash out</button>' : ''}</div>`);
  if (o.playerWon) p.el.prepend(confetti());
  on(p, '[data-again]', () => { p.close(); o.onAgain(); });
  on(p, '[data-ledger]', o.onLedger);
  if (o.cashOut) on(p, '[data-cash]', o.cashOut);
  return p;
}

// Win celebration: snowflakes, stars and red/green/gold ribbons falling behind the card. CSS only, loops while open.
const BITS = ['❄', '❅', '★', '', '', ''];
const HUES = ['#e8413c', '#2fa55a', '#f6c93e', '#ffffff', '#8fd3ff'];
function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 80; i++) {
    const b = document.createElement('i');
    const glyph = BITS[i % BITS.length];
    b.textContent = glyph;
    if (!glyph) b.className = 'ribbon';
    b.style.cssText = `--x:${Math.random() * 100}vw;--drift:${(Math.random() - 0.5) * 30}vw;--spin:${(Math.random() - 0.5) * 1440}deg;`
      + `--dur:${3 + Math.random() * 3}s;--delay:${i < 40 ? Math.random() * 0.6 : 0.6 + Math.random() * 4}s;`
      + `--size:${0.8 + Math.random() * 1.1}rem;--hue:${HUES[i % HUES.length]}`;
    box.append(b);
  }
  return box;
}
