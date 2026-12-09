// Non-blocking toasts (GDD §15.4). Text is fixed copy; links are fixed URLs.
import type { GameEvent } from '../game/types';

export function createToasts(root: HTMLElement) {
  const box = document.createElement('div');
  box.className = 'toasts';
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  root.append(box);
  function show(text: string, actions: { label: string; run(): void }[] = [], link?: { label: string; href: string }, ms = 0) {
    const t = document.createElement('div');
    t.className = 'toast';
    const p = document.createElement('p');
    p.textContent = text;
    t.append(p);
    if (link) {
      const a = document.createElement('a');
      Object.assign(a, { href: link.href, target: '_blank', rel: 'noopener', textContent: link.label });
      p.append(' ', a);
    }
    for (const a of actions) {
      const b = document.createElement('button');
      b.textContent = a.label;
      b.addEventListener('click', () => { t.remove(); a.run(); });
      t.append(b);
    }
    const close = document.createElement('button');
    close.textContent = 'Close';
    close.addEventListener('click', () => t.remove());
    t.append(close);
    box.append(t);
    if (ms) setTimeout(() => t.remove(), ms);
    return t;
  }
  return { show, clear: () => box.replaceChildren() };
}
export type Toasts = ReturnType<typeof createToasts>;

export function toastForError(toasts: Toasts, e: Extract<GameEvent, { type: 'error' }>, act: { topUp(): void; resume(): void }) {
  toasts.clear();
  if (e.code === 'insufficientFunds')
    return toasts.show('Your sled ran out of ETH.', [{ label: 'Top up', run: act.topUp }]);
  if (e.code === 'relayer')
    return toasts.show("Zama's decoder isn't answering. Your game is saved.", [{ label: 'Try again', run: act.resume }],
      { label: 'Zama status', href: 'https://status.zama.org' });
  return toasts.show("That move didn't go through. Your game is saved.", [{ label: 'Try again', run: act.resume }]);
}
