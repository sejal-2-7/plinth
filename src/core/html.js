/**
 * HTML that is already safe to print. The template engine escapes every value
 * except instances of this class, so "is this escaped?" is answered by the type
 * and never by whoever writes the theme.
 */
export class SafeHtml {
  /** @param {string} html */
  constructor(html) {
    this.html = html;
  }

  toString() {
    return this.html;
  }
}

/** @type {Record<string, string>} */
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * Escapes text for use in element content and in quoted attributes.
 * @param {string} text
 * @returns {string}
 */
export function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (c) => /** @type {string} */ (ESCAPES[c]));
}

/**
 * Removes characters that XML 1.0 does not allow at all, not even escaped.
 * @param {string} text
 * @returns {string}
 */
export function escapeXml(text) {
  // eslint-disable-next-line no-control-regex
  return escapeHtml(text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, ''));
}
