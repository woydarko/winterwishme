// Full-screen panels: title, how to play, pause menu, game over.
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
  const p = panel(root, 'title', `
    <h1>Winter Wish Me</h1>
    <p class="lede">Santa lost his job to a delivery drone. Now he sits at a picnic table in the woods with a snowball cannon.
      Some snowballs have rocks inside. Nobody knows which: not you, not Santa, not the blockchain.</p>
    <div class="row">
      <button class="primary" data-chain ${o.chainReady ? '' : 'disabled'}>Play on Sepolia</button>
      <button data-practice>Practice off-chain</button>
      <button class="link" data-howto>How to play</button>
    </div>
    <p class="fine">${o.chainReady ? 'Sepolia play needs a wallet with a little test ETH. One popup to fund your sled, then none.'
      : 'The Sepolia contract is not deployed yet. Practice works now.'}
      Practice runs in your browser and is not checked on-chain.</p>`);
  on(p, '[data-chain]', () => { p.close(); o.onChain(); });
  on(p, '[data-practice]', () => { p.close(); o.onPractice(); });
  on(p, '[data-howto]', o.onHowTo);
  return p;
}

const CARDS = [
  ['The goal', 'Give Santa four bumps on the head before he gives you four. Each rock is one bump.'],
  ['Shooting', 'The slate shows how many rocks and plain snowballs are in the cannon, never the order. Blast Santa or blast yourself. Plain snow on yourself means you go again.'],
  ['Items', 'Use items before you shoot. Goggles and the Hair Dryer act right away. The others are packed with your shot. Keys 1 to 4 use your tray, S and M fire.'],
  ['Why encrypted?', 'The next snowball lives encrypted on Sepolia with Zama FHE. No explorer can read it, so nobody can peek. Not even Santa, who does his math on the ciphertext.'],
];

export function showHowTo(root: HTMLElement, onDone: () => void) {
  let i = 0;
  const p = panel(root, 'howto', '<div class="howto-body"></div>');
  const body = p.el.querySelector<HTMLElement>('.howto-body')!;
  const draw = () => {
    const [h, t] = CARDS[i];
    body.innerHTML = `<p class="step">${i + 1} / ${CARDS.length}</p><h2>${h}</h2><p>${t}</p>
      <div class="row"><button class="primary" data-next>${i === CARDS.length - 1 ? 'Sit down at the table' : 'Next'}</button>
      <button class="link" data-skip>Skip</button></div>`;
    body.querySelector<HTMLElement>('[data-next]')!.focus();
  };
  body.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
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
    <label><input type="checkbox" data-motion ${o.reducedMotion ? 'checked' : ''}> Reduce motion (no shakes or wobble)</label>
    <label><input type="checkbox" data-mute ${o.muted ? 'checked' : ''}> Mute sound</label>
    <div class="row"><button class="primary" data-resume>Back to the table</button>
    <button data-howto>How to play</button><button class="link" data-quit>Leave the table</button></div>
    ${o.onDebugLog ? '<p class="fine"><button class="link" data-debuglog>Copy debug log</button> <span data-debugmsg role="status"></span></p>' : ''}`);
  p.el.querySelector<HTMLInputElement>('[data-motion]')!.addEventListener('change', (e) => o.onMotion((e.target as HTMLInputElement).checked));
  p.el.querySelector<HTMLInputElement>('[data-mute]')!.addEventListener('change', (e) => o.onMute((e.target as HTMLInputElement).checked));
  on(p, '[data-resume]', p.close);
  on(p, '[data-howto]', () => { p.close(); o.onHowTo(); });
  on(p, '[data-quit]', () => { p.close(); o.onQuit(); });
  if (o.onDebugLog) on(p, '[data-debuglog]', () => { o.onDebugLog!(); p.el.querySelector('[data-debugmsg]')!.textContent = 'Copied and downloaded.'; });
  return p;
}

export function showGameOver(root: HTMLElement, o: { playerWon: boolean; rounds: number; shots: number; onLedger(): void; onAgain(): void; cashOut?: () => void }) {
  const p = panel(root, 'over', `
    <h2>${o.playerWon ? 'Santa is taking a nap. A long one. Merry Christmas.' : 'You see four Santas. All of them are laughing.'}</h2>
    <p>${o.rounds} round${o.rounds === 1 ? '' : 's'}, ${o.shots} snowballs revealed and checked.</p>
    <div class="row"><button class="primary" data-again>Play again</button>
    <button data-ledger>Verify this match</button>${o.cashOut ? '<button class="link" data-cash>Cash out</button>' : ''}</div>`);
  on(p, '[data-again]', () => { p.close(); o.onAgain(); });
  on(p, '[data-ledger]', o.onLedger);
  if (o.cashOut) on(p, '[data-cash]', o.cashOut);
  return p;
}
