// Dialogs. Side sheets on wide screens, bottom sheets on tall phones; one open at a time.
import { h, icon } from './dom.js';
import { UI } from './icons.js';

const FOCUSABLE = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), [tabindex="0"]';

export function createSheets(root, backgrounds) {
  const layer = h('div.sheet-layer', { hidden: true });
  root.append(layer);
  let current = null;

  layer.addEventListener('pointerdown', (event) => { if (event.target === layer && current?.dismissable) close(); });
  layer.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || !current) return;
    const items = [...current.el.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent);
    const edge = event.shiftKey ? items[0] : items.at(-1);
    if (items.length && document.activeElement === edge) {
      event.preventDefault();
      (event.shiftKey ? items.at(-1) : items[0]).focus();
    }
  });

  function open({ title, body, actions, className = '', dismissable = true, onClose, focus }) {
    close({ silent: true });
    const el = h('div.sheet.panel', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, class: className },
      h('div.sheet-head', null, h('h2', null, title),
        dismissable && h('button.icon-btn', { 'aria-label': 'Close', onclick: () => close() }, icon(UI.close))),
      h('div.sheet-body', null, body), actions && h('div.sheet-actions', null, actions));
    current = { el, onClose, dismissable, returnTo: document.activeElement };
    layer.className = `sheet-layer ${className}`;
    layer.replaceChildren(el);
    layer.hidden = false;
    backgrounds().forEach((node) => { node.inert = true; });
    (focus ?? el.querySelector('[aria-checked="true"]') ?? el.querySelector(FOCUSABLE))?.focus({ focusVisible: false, preventScroll: true });
    return el;
  }

  function close({ silent = false } = {}) {
    if (!current) return false;
    const { onClose, returnTo } = current;
    current = null;
    layer.hidden = true;
    layer.replaceChildren();
    backgrounds().forEach((node) => { node.inert = false; });
    if (!silent && returnTo?.isConnected) returnTo.focus({ preventScroll: true, focusVisible: false });
    onClose?.();
    return true;
  }

  return { open, close, get isOpen() { return Boolean(current); }, get dismissable() { return current?.dismissable; } };
}
