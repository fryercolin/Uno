// Tiny DOM helpers. Strings always become text nodes, so names from the server can never be parsed as HTML.

/**
 * @param {string} tag e.g. 'button.btn.primary'
 * @param {object} [props] attributes; `on*` functions become listeners; null and false are skipped
 * @param {...(Node|string|number|null|false|Array)} children
 */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (name === 'button') el.type = 'button';
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.classList.add(...value.split(' ').filter(Boolean));
    else if (key === 'value' || key === 'checked') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

/** Turns one of our own static SVG strings into a decorative element. Never pass server text here. */
export function icon(markup, className = 'icon') {
  const template = document.createElement('template');
  template.innerHTML = markup;
  const el = template.content.firstElementChild;
  el.setAttribute('class', className);
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('focusable', 'false');
  return el;
}

/** Replaces children but keeps keyboard focus on the element with the same data-key. */
export function refill(container, ...children) {
  const key = container.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  container.replaceChildren(...children.flat(Infinity).filter(Boolean));
  if (key) container.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

export function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

/** Arrow keys inside a radio group, as native radios behave. */
export function segmented({ label, choices, value, onPick, disabled = false, className = '' }) {
  const buttons = choices.map((choice) =>
    h('button.seg', {
      role: 'radio',
      'aria-label': choice.aria,
      onclick: () => { if (group.getAttribute('aria-disabled') !== 'true') { set(choice.id); onPick(choice.id); } },
    }, choice.icon, choice.label && h('span', null, choice.label)));
  const group = h('div.segmented', { role: 'radiogroup', 'aria-label': label, class: className }, buttons);
  const set = (id) => choices.forEach((choice, i) => {
    const on = choice.id === id;
    buttons[i].setAttribute('aria-checked', on);
    buttons[i].tabIndex = on ? 0 : -1;
  });
  const setDisabled = (off) => {
    group.setAttribute('aria-disabled', off);
    buttons.forEach((b) => { b.disabled = off; });
  };
  group.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const at = buttons.indexOf(document.activeElement);
    if (!step || at < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const next = (at + step + buttons.length) % buttons.length;
    buttons[next].focus();
    buttons[next].click();
  });
  set(value);
  setDisabled(disabled);
  return { el: group, set, setDisabled };
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard access needs https; play over a home network usually has only http.
    const area = h('textarea', { style: 'position:fixed;opacity:0', readonly: true });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* reported to the caller */ }
    area.remove();
    return ok;
  }
}
