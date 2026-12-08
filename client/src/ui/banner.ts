// Turn banner (owner playtest: "who is moving?"). One centered line, fixed copy, animated in and out by CSS.
export function createBanner(root: HTMLElement) {
  const el = document.createElement('div');
  el.className = 'banner';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'assertive');
  el.hidden = true;
  root.append(el);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (text: string, ms: number) => {
    clearTimeout(timer);
    el.textContent = text;
    el.style.setProperty('--banner-ms', `${ms}ms`);
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth; // restart the animation when a banner replaces another
    el.classList.add('show');
    timer = setTimeout(() => { el.hidden = true; }, ms);
  };
}
