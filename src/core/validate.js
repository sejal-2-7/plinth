/** A problem with something the user sent. `path` says where, for example `blocks[2].text`. */
export class ValidationError extends Error {
  /**
   * @param {string} path
   * @param {string} message
   */
  constructor(path, message) {
    super(path ? `${path}: ${message}` : message);
    this.name = 'ValidationError';
    this.path = path;
    this.reason = message;
  }
}

/** A problem that the person can fix, with a message written for them. */
export class ExplainedError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ExplainedError';
  }
}

/**
 * @param {unknown} value
 * @param {string} path
 * @returns {Record<string, unknown>}
 */
export function asObject(value, path) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(path, 'must be an object');
  }
  return /** @type {Record<string, unknown>} */ (value);
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {{ max: number, oneLine?: boolean, required?: boolean }} rules
 * @returns {string}
 */
export function asText(value, path, { max, oneLine = false, required = false }) {
  if (typeof value !== 'string') throw new ValidationError(path, 'must be text');
  const text = oneLine ? value.replace(/\s+/g, ' ').trim() : value.replace(/\r\n?/g, '\n');
  if (required && text.trim() === '') throw new ValidationError(path, 'cannot be empty');
  if (text.length > max) throw new ValidationError(path, `is longer than ${max} characters`);
  return text;
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {number} max
 * @returns {unknown[]}
 */
export function asArray(value, path, max) {
  if (!Array.isArray(value)) throw new ValidationError(path, 'must be a list');
  if (value.length > max) throw new ValidationError(path, `has more than ${max} items`);
  return value;
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function asInteger(value, path, min, max) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(path, `must be a whole number from ${min} to ${max}`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} path
 * @returns {string}
 */
export function asId(value, path) {
  if (typeof value !== 'string' || !isId(value)) throw new ValidationError(path, 'is not a valid id');
  return value;
}

/** @param {string} value */
export function isId(value) {
  return /^[a-z0-9][a-z0-9-]{0,39}$/.test(value);
}

/** Makes a random 12-character id. */
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}
