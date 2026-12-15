/** @typedef {import('../core/entry.js').Entry} Entry */
/** @typedef {import('../core/settings.js').Settings} Settings */
/** @typedef {import('../site/plan.js').Media} Media */
/** @typedef {Pick<Entry, 'id' | 'type' | 'title' | 'slug' | 'status' | 'date' | 'tags' | 'updatedAt'>} EntryBrief */
/** @typedef {{ siteUrl: string, upToDate: boolean, last: import('../server/publisher.js').LastPublish | null }} PublishState */

/** An error the server explained. `field` names the detail that is wrong. */
export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {string} [field]
   */
  constructor(status, message, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

/**
 * @param {string} method
 * @param {string} path
 * @param {{ body?: BodyInit, headers?: Record<string, string> }} [options]
 * @returns {Promise<any>}
 */
async function request(method, path, { body, headers } = {}) {
  /** @type {Response} */
  let response;
  try {
    response = await fetch(path, { method, body: body ?? null, headers: headers ?? {} });
  } catch {
    throw new ApiError(0, 'The server is not answering. Check that "npm start" is still running.');
  }
  const data = await response.json();
  if (response.ok) return data;
  const { message, field } = data.error;
  throw new ApiError(response.status, field ? `${fieldName(field)} ${message}` : message, field);
}

/** @param {string} field */
function fieldName(field) {
  /** @type {Record<string, string>} */
  const names = { slug: 'The address', title: 'The title', date: 'The date', summary: 'The summary', baseUrl: 'The site address', postsPerPage: 'Posts per page', home: 'The home page' };
  return names[field] ?? (field.startsWith('tags') ? 'A tag' : field.startsWith('blocks') ? `A block (${field})` : field);
}

/**
 * @param {string} method
 * @param {string} path
 * @param {unknown} value
 */
const sendJson = (method, path, value) =>
  request(method, path, { body: JSON.stringify(value), headers: { 'content-type': 'application/json' } });

export const api = {
  /** @returns {Promise<EntryBrief[]>} */
  entries: () => request('GET', '/api/entries'),
  /** @param {string} id @returns {Promise<Entry>} */
  entry: (id) => request('GET', `/api/entries/${id}`),
  /** @param {Partial<Entry>} entry @returns {Promise<Entry>} */
  createEntry: (entry) => sendJson('POST', '/api/entries', entry),
  /** @param {Entry} entry @returns {Promise<Entry>} */
  saveEntry: (entry) => sendJson('PUT', `/api/entries/${entry.id}`, entry),
  /** @param {string} id */
  deleteEntry: (id) => request('DELETE', `/api/entries/${id}`),
  /** @param {Entry} entry @returns {Promise<{ url: string }>} */
  preview: (entry) => sendJson('PUT', `/api/preview/${entry.id}`, entry),
  /** @param {string} id */
  dropPreview: (id) => request('DELETE', `/api/preview/${id}`),
  /** @returns {Promise<Media[]>} */
  media: () => request('GET', '/api/media'),
  /** @param {File} file @returns {Promise<Media>} */
  upload: (file) =>
    request('POST', '/api/media', {
      body: file,
      headers: { 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) },
    }),
  /** @param {string} id */
  deleteMedia: (id) => request('DELETE', `/api/media/${id}`),
  /** @returns {Promise<Settings>} */
  settings: () => request('GET', '/api/settings'),
  /** @param {Settings} settings @returns {Promise<Settings>} */
  saveSettings: (settings) => sendJson('PUT', '/api/settings', settings),
  /** @returns {Promise<{ id: string, name: string, description: string }[]>} */
  themes: () => request('GET', '/api/themes'),
  /** @returns {Promise<PublishState>} */
  publishState: () => request('GET', '/api/publish'),
  /** @returns {Promise<PublishState>} */
  publish: () => request('POST', '/api/publish'),
};
