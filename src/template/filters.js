import { formatDate } from '../core/dates.js';

/**
 * Filters a theme can use. Error messages follow the filter's name.
 * @type {Record<string, (value: unknown, arg: unknown) => unknown>}
 */
export const FILTERS = {
  date(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('needs a date');
    return formatDate(value);
  },
  length(value) {
    if (typeof value !== 'string' && !Array.isArray(value)) throw new Error('needs text or a list');
    return value.length;
  },
  limit(value, count) {
    if (!Array.isArray(value)) throw new Error('needs a list');
    if (typeof count !== 'number') throw new Error('needs a number, as in limit: 3');
    return value.slice(0, count);
  },
  default(value, fallback) {
    return value === undefined || value === null || value === '' ? fallback : value;
  },
};
