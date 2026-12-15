/** @typedef {string | Node | null | undefined | false} Child */

/**
 * Makes an element. Properties starting with `on` are event listeners, the rest
 * are attributes: `true` adds one without a value, and `false`, `null` and
 * `undefined` leave it out. Text is always set as text, never as HTML.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, unknown>} [props]
 * @param {...(Child | Child[])} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith('on')) el.addEventListener(name.slice(2), /** @type {EventListener} */ (value));
    else if (name === 'value') /** @type {HTMLInputElement} */ (/** @type {unknown} */ (el)).value = String(value);
    else if (name === 'checked') /** @type {HTMLInputElement} */ (/** @type {unknown} */ (el)).checked = Boolean(value);
    else if (value === true) el.setAttribute(name, '');
    else if (value !== false && value !== null && value !== undefined) el.setAttribute(name, String(value));
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/**
 * A labelled form field.
 * @param {string} label
 * @param {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} control
 * @param {string} [hint]
 */
export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
}

/** @type {number | undefined} */
let hideTimer;

/**
 * Shows a short message at the bottom of the window.
 * @param {string} message
 * @param {'ok' | 'bad'} [kind]
 */
export function notify(message, kind = 'ok') {
  const box = /** @type {HTMLElement} */ (document.getElementById('notice'));
  box.textContent = message;
  box.className = kind;
  box.hidden = false;
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => (box.hidden = true), kind === 'bad' ? 8000 : 3000);
}

/**
 * Runs something and shows its error, if it has one, to the person.
 * @param {() => Promise<unknown> | unknown} work
 */
export async function attempt(work) {
  try {
    await work();
    return true;
  } catch (error) {
    console.warn(error);
    notify(/** @type {Error} */ (error).message, 'bad');
    return false;
  }
}

/**
 * Opens a dialog and waits for its answer.
 * @template T
 * @param {string} title
 * @param {(done: (answer: T) => void) => Child[]} build
 * @returns {Promise<T | null>} null when the dialog was closed without an answer
 */
export function openDialog(title, build) {
  const before = document.activeElement;
  return new Promise((resolve) => {
    /** @type {T | null} */
    let answer = null;
    const dialog = h('dialog', { 'aria-label': title });
    const done = (/** @type {T} */ value) => {
      answer = value;
      dialog.close();
    };
    dialog.append(
      h(
        'div',
        { class: 'dialog-head' },
        h('h2', {}, title),
        h('button', { type: 'button', class: 'plain', onclick: () => dialog.close() }, 'Close'),
      ),
      ...build(done).filter((c) => c !== null && c !== undefined && c !== false),
    );
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
      resolve(answer);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/**
 * Asks a question with named answers.
 * @param {string} title
 * @param {string} text
 * @param {{ label: string, value: string, kind?: 'main' | 'danger' }[]} answers
 * @returns {Promise<string | null>}
 */
export function ask(title, text, answers) {
  return openDialog(title, (done) => [
    h('p', {}, text),
    h(
      'div',
      { class: 'dialog-foot' },
      answers.map((a) => h('button', { type: 'button', class: a.kind ?? '', onclick: () => done(a.value) }, a.label)),
    ),
  ]);
}

/**
 * Opens a small menu under an element. Arrow keys move, Escape closes.
 * @param {HTMLElement} anchor
 * @param {{ label: string, hint?: string, run: () => void }[]} items
 * @param {{ label: string, onclose?: () => void }} options
 */
export function openMenu(anchor, items, { label, onclose }) {
  document.querySelector('.menu')?.dispatchEvent(new Event('close'));
  const menu = h('div', { class: 'menu', role: 'menu', 'aria-label': label });
  let chosen = false;
  const close = () => {
    if (!menu.isConnected) return;
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
    if (!chosen) onclose?.();
  };
  const outside = (/** @type {PointerEvent} */ e) => {
    if (!menu.contains(/** @type {Node} */ (e.target))) close();
  };
  for (const item of items) {
    menu.append(
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          onclick: () => {
            chosen = true;
            close();
            item.run();
          },
        },
        h('span', {}, item.label),
        item.hint ? h('small', {}, item.hint) : null,
      ),
    );
  }
  menu.addEventListener('close', close);
  menu.addEventListener('keydown', (e) => {
    const buttons = [...menu.querySelectorAll('button')];
    const at = buttons.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
    if (e.key === 'ArrowDown') buttons[(at + 1) % buttons.length]?.focus();
    else if (e.key === 'ArrowUp') buttons[(at - 1 + buttons.length) % buttons.length]?.focus();
    else if (e.key === 'Home') buttons[0]?.focus();
    else if (e.key === 'End') buttons[buttons.length - 1]?.focus();
    else if (e.key === 'Escape' || e.key === 'Tab') close();
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && e.key !== ' ') {
      const rest = [...buttons.slice(at + 1), ...buttons.slice(0, at + 1)];
      rest.find((b) => b.textContent?.toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  document.body.append(menu);
  const at = anchor.getBoundingClientRect();
  const top = at.bottom + 4 + menu.offsetHeight > innerHeight ? Math.max(8, at.top - 4 - menu.offsetHeight) : at.bottom + 4;
  menu.style.left = `${Math.max(8, Math.min(at.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${top}px`;
  document.addEventListener('pointerdown', outside, true);
  menu.querySelector('button')?.focus();
}
