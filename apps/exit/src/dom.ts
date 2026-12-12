/** Tiny DOM builder. All text goes through textContent, so nothing user- or chain-supplied is parsed as HTML. */
type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | boolean | number | ((e: Event) => void) | undefined>;

export function h(tag: string, attrs: Attrs = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS: Record<string, string> = {
  key: 'M14.5 9.5m-5 0a5 5 0 1 0 10 0 5 5 0 1 0-10 0M10.9 13.1 3 21m3-3 2.5 2.5M5.5 15.5 8 18',
  check: 'M5 12.5 10 17.5 19.5 7',
  shield: 'M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6zM8.8 12l2.2 2.2 4.4-4.4',
  alert: 'M12 3.5 2.5 20h19zM12 10v4.5M12 17.5v.01',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
  lock: 'M6.5 10.5h11a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-8.5a1 1 0 0 1 1-1zM8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3',
  out: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10',
  sun: 'M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.5v.01',
  x: 'M6 6l12 12M18 6 6 18',
};

export function icon(name: keyof typeof ICONS, size = 20): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', ICONS[name] ?? '');
  svg.append(p);
  return svg;
}

export function button(label: string, onClick: () => void, opts: { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; icon?: keyof typeof ICONS; disabled?: boolean; id?: string } = {}) {
  const b = h('button', { class: `btn btn-${opts.variant ?? 'primary'} btn-block`, type: 'button', id: opts.id, disabled: opts.disabled }) as HTMLButtonElement;
  if (opts.icon) b.append(icon(opts.icon));
  b.append(h('span', {}, label));
  b.addEventListener('click', onClick);
  return b;
}

export function setBusy(b: HTMLButtonElement, busy: boolean, label?: string) {
  b.disabled = busy;
  b.setAttribute('aria-busy', String(busy));
  const span = b.querySelector('span:last-child');
  if (busy) {
    if (!b.querySelector('.spinner')) b.prepend(h('span', { class: 'spinner', 'aria-hidden': 'true' }));
    if (label && span) span.textContent = label;
  } else {
    b.querySelector('.spinner')?.remove();
    if (label && span) span.textContent = label;
  }
}

export function alertBox(tone: 'info' | 'warning' | 'danger' | 'success', text: string, title?: string) {
  return h(
    'div',
    { class: `alert ${tone === 'info' ? '' : `alert-${tone}`}`, role: tone === 'danger' ? 'alert' : 'status' },
    icon(tone === 'success' ? 'check' : tone === 'info' ? 'info' : 'alert'),
    h('div', {}, title ? h('div', { style: 'font-weight:700' }, title) : null, h('div', { class: title ? 'muted' : '' }, text)),
  );
}
