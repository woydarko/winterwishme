// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createToasts, toastForError } from './toast';
import { createLedger } from './ledger';
import { showTitle } from './screens';
import { createStore } from '../store';
import { view } from '../testkit';

describe('error toasts', () => {
  it('insufficient funds triggers top-up toast', () => {
    const root = document.createElement('div');
    const toasts = createToasts(root);
    const topUp = vi.fn(), resume = vi.fn();
    toastForError(toasts, { type: 'error', code: 'insufficientFunds', message: 'insufficient funds for gas' }, { topUp, resume });
    expect(root.textContent).toMatch(/out of ETH/i);
    const btn = [...root.querySelectorAll('button')].find((b) => /top up/i.test(b.textContent!))!;
    btn.click();
    expect(topUp).toHaveBeenCalled();
  });

  it('relayer trouble offers resume and the status page', () => {
    const root = document.createElement('div');
    const resume = vi.fn();
    toastForError(createToasts(root), { type: 'error', code: 'relayer', message: 'fetch failed' }, { topUp: vi.fn(), resume });
    expect(root.querySelector('a')!.getAttribute('href')).toBe('https://status.zama.org');
    [...root.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent!))!.click();
    expect(resume).toHaveBeenCalled();
  });
});

describe('fairness ledger', () => {
  it('renders one row per reveal and round load, with explorer links', () => {
    const root = document.createElement('div');
    const store = createStore();
    const ledger = createLedger(root, store, () => 'https://sepolia.etherscan.io');
    store.land({ type: 'roundLoaded', round: 1, n: 3, r: 1, playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0], txHash: '0xaa' });
    store.apply({ type: 'state', view: view({ round: 1 }) });
    store.land({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1, actionTx: '0xbb', resolveTx: '0xcc' });
    ledger.toggle();
    const rows = root.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toMatch(/You.*Santa.*Rock/s);
    const hrefs = [...rows[1].querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['https://sepolia.etherscan.io/tx/0xbb', 'https://sepolia.etherscan.io/tx/0xcc']);
    ledger.toggle();
    expect(root.querySelector('.drawer')).toBeNull();
  });

  it('practice mode says the rows are not on-chain', () => {
    const root = document.createElement('div');
    const store = createStore();
    const ledger = createLedger(root, store, () => null);
    store.land({ type: 'reveal', kind: 'eject', shooter: 'player', target: null, isRock: false, damage: 0 });
    ledger.toggle();
    expect(root.textContent).toMatch(/practice/i);
    expect(root.querySelectorAll('tbody a')).toHaveLength(0);
  });
});

describe('main menu title', () => {
  it('renders logo image without kicker text', () => {
    const root = document.createElement('div');
    const p = showTitle(root, { chainReady: false, onChain: vi.fn(), onPractice: vi.fn(), onHowTo: vi.fn() });
    const img = p.el.querySelector('h1 img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('src')).toBe('/assets/ui/logo.webp');
    expect(img!.getAttribute('alt')).toBe('Winter Wish Me');
    expect(p.el.querySelector('.kicker')).toBeNull();
    expect(p.el.textContent).not.toMatch(/snowball duel with Santa/i);
    p.close();
  });
});
