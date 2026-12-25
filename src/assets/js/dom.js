// Small helpers for building pages. Text always goes in as text, never as HTML,
// so nothing in a question, a name or a note can turn into markup.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// h('button', { class: 'btn', type: 'button', onclick: save }, 'Save')
// Attributes that are null, undefined or false are left out, and so are such
// children, which makes conditions easy to write in place.
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  setAttrs(node, attrs);
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

function setAttrs(node, attrs) {
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
}

// The same for SVG: svg('circle', { r: 8 })
export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  setAttrs(node, attrs);
  node.append(...children);
  return node;
}

export function fill(node, ...children) {
  node.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

// The same, but only when it says something else now, or a link leads somewhere else: news
// from another tab or device must not take the focus off a button, or a selection away.
export function put(node, ...children) {
  const next = h('div', {}, children);
  const gist = (box) => [box.textContent, ...$$('a', box).map((a) => a.getAttribute('href'))].join(' ');
  if (gist(next) !== gist(node)) fill(node, ...next.childNodes);
}

// Say something to a screen reader without moving the focus. Set twice, so that
// the same words are read again.
export function say(text) {
  const box = document.getElementById('said');
  if (!box) return;
  box.textContent = '';
  setTimeout(() => { box.textContent = text; }, 50);
}

// Move the reader to a heading that has just appeared.
export function goTo(node, { scroll = true } = {}) {
  if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');
  node.focus({ preventScroll: true });
  if (scroll) node.scrollIntoView({ block: 'start' });
}

// → whether it worked. Old browsers and embedded ones lack the clipboard API or
// refuse it; selecting a hidden field and copying still works in most of them.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* try the old way */ }
  const field = h('textarea', { class: 'sr-only', readonly: true, 'aria-hidden': 'true' });
  field.value = text;
  const back = document.activeElement;
  document.body.append(field);
  field.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* no way at all */ }
  field.remove();
  back?.focus?.({ preventScroll: true });
  return ok;
}

// The phone's share sheet. → 'shared', 'canceled', or null where there is none.
export async function share(data) {
  if (!navigator.canShare?.(data)) return null;
  try {
    await navigator.share(data);
    return 'shared';
  } catch (err) {
    return err.name === 'AbortError' ? 'canceled' : null;
  }
}
