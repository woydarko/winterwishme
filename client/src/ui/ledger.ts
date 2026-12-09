// Fairness Ledger drawer (GDD §15.1): every revealed snowball and every round load, with Sepolia links.
import type { Store, LedgerRow } from '../store';

const who = (s: string | null) => (s === 'player' ? 'You' : s === 'santa' ? 'Santa' : '—');

export function createLedger(root: HTMLElement, store: Store, explorerOf: () => string | null) {
  let drawer: HTMLElement | null = null;
  let explorer = explorerOf();
  const link = (label: string, hash?: string) => {
    if (!hash || !explorer) return '';
    return `<a href="${explorer}/tx/${encodeURIComponent(hash)}" target="_blank" rel="noopener">${label}</a> `;
  };
  const row = (r: LedgerRow) => r.kind === 'load'
    ? `<tr><td>${r.round}</td><td colspan="3">Loaded: ${r.r} rock${r.r === 1 ? '' : 's'}, ${r.n - r.r} snow</td><td>${link('seed', r.resolveTx)}</td></tr>`
    : `<tr><td>${r.round}</td><td>${who(r.shooter)}</td><td>${r.kind === 'eject' ? 'Hair Dryer' : who(r.target)}</td>
       <td>${r.isRock ? 'Rock' : 'Snow'}${r.damage ? ` (-${r.damage})` : ''}</td><td>${link('action', r.actionTx)}${link('reveal', r.resolveTx)}</td></tr>`;

  function render() {
    if (!drawer) return;
    explorer = explorerOf();
    const rows = store.get().ledger;
    drawer.innerHTML = `<h2>Fairness Ledger</h2>
      <p class="empty">${explorer ? 'Every reveal comes with a Zama proof that the contract checks. The links open Sepolia.'
        : 'Practice game: worked out in your browser, not on-chain.'}</p>
      <table><thead><tr><th>Round</th><th>Shooter</th><th>Target</th><th>Result</th><th>Sepolia</th></tr></thead>
      <tbody>${rows.length ? rows.map(row).join('') : '<tr><td colspan="5" class="empty">Nothing yet.</td></tr>'}</tbody></table>
      <p><button data-close>Close <kbd>L</kbd></button></p>`;
    drawer.querySelector('[data-close]')!.addEventListener('click', toggle);
  }
  function toggle() {
    if (drawer) { drawer.remove(); drawer = null; return; }
    drawer = document.createElement('aside');
    drawer.className = 'drawer';
    drawer.setAttribute('aria-label', 'Fairness Ledger');
    root.append(drawer);
    render();
    drawer.querySelector<HTMLElement>('[data-close]')!.focus();
  }
  store.subscribe(render);
  return { toggle, isOpen: () => !!drawer };
}
