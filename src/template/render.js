/** The theme language, part two: syntax tree and data in, HTML out. */

import { escapeHtml, SafeHtml } from '../core/html.js';
import { FILTERS } from './filters.js';
import { TemplateError } from './parse.js';

/** @typedef {import('./parse.js').Expr} Expr */
/** @typedef {import('./parse.js').Node} Node */
/** @typedef {import('./parse.js').Position} Position */
/** @typedef {import('./parse.js').Template} Template */
/** @typedef {Record<string, unknown>} Scope */

const MAX_DEPTH = 40;

export class TemplateSet {
  /** @param {Iterable<Template>} templates */
  constructor(templates) {
    /** @type {Map<string, Template>} */
    this.templates = new Map();
    for (const t of templates) this.templates.set(t.name, t);
  }

  /** @param {string} name */
  has(name) {
    return this.templates.has(name);
  }

  /**
   * @param {string} name
   * @param {Scope} data
   * @returns {string}
   */
  render(name, data) {
    const template = this.templates.get(name);
    if (template === undefined) throw new Error(`This theme has no template called "${name}".`);
    return this.renderTemplate(template, data, 0);
  }

  /**
   * @param {Template} template
   * @param {Scope} data
   * @param {number} depth
   * @returns {string}
   */
  renderTemplate(template, data, depth) {
    const run = new Run(this, template, depth);
    const html = run.nodes(template.nodes, data);
    if (template.layout === null) return html;
    const layout = run.find(template.layout, { line: 1, column: 1 });
    return this.renderTemplate(layout, { ...data, content: new SafeHtml(html) }, depth + 1);
  }
}

class Run {
  /**
   * @param {TemplateSet} set
   * @param {Template} template
   * @param {number} depth
   */
  constructor(set, template, depth) {
    this.set = set;
    this.template = template;
    this.depth = depth;
  }

  /**
   * @param {Position} pos
   * @param {string} message
   */
  error(pos, message) {
    return new TemplateError(this.template.name, pos, message);
  }

  /**
   * @param {string} name
   * @param {Position} pos
   */
  find(name, pos) {
    const template = this.set.templates.get(name);
    if (template === undefined) throw this.error(pos, `there is no template called "${name}"`);
    if (this.depth >= MAX_DEPTH) throw this.error(pos, `"${name}" keeps including itself`);
    return template;
  }

  /**
   * @param {Node[]} nodes
   * @param {Scope} scope
   * @returns {string}
   */
  nodes(nodes, scope) {
    let out = '';
    for (const node of nodes) out += this.node(node, scope);
    return out;
  }

  /**
   * @param {Node} node
   * @param {Scope} scope
   * @returns {string}
   */
  node(node, scope) {
    switch (node.kind) {
      case 'text':
        return node.text;
      case 'print':
        return this.print(this.value(node.value, scope), node.pos);
      case 'if': {
        const hit = node.branches.find((b) => isTrue(this.value(b.test, scope)));
        return this.nodes(hit ? hit.body : node.otherwise, scope);
      }
      case 'for': {
        const list = this.value(node.list, scope);
        if (!Array.isArray(list)) throw this.error(node.pos, '"for" needs a list');
        if (list.length === 0) return this.nodes(node.otherwise, scope);
        return list
          .map((item, i) => {
            const loop = { first: i === 0, last: i === list.length - 1, number: i + 1 };
            return this.nodes(node.body, { ...scope, [node.name]: item, loop });
          })
          .join('');
      }
      case 'include': {
        const template = this.find(node.template, node.pos);
        const inner = { ...scope };
        for (const { name, value } of node.args) inner[name] = this.value(value, scope);
        return this.set.renderTemplate(template, inner, this.depth + 1);
      }
    }
  }

  /**
   * @param {unknown} value
   * @param {Position} pos
   * @returns {string}
   */
  print(value, pos) {
    if (value instanceof SafeHtml) return value.html;
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') return escapeHtml(value);
    if (typeof value === 'number') return String(value);
    const kind = Array.isArray(value) ? 'a list' : typeof value === 'object' ? 'a group of values' : 'true or false';
    throw this.error(pos, `this is ${kind}, which cannot be printed`);
  }

  /**
   * @param {Expr} expr
   * @param {Scope} scope
   * @returns {unknown}
   */
  value(expr, scope) {
    switch (expr.kind) {
      case 'literal':
        return expr.value;
      case 'path':
        return this.path(expr.parts, expr.pos, scope);
      case 'not':
        return !isTrue(this.value(expr.value, scope));
      case 'and': {
        const left = this.value(expr.left, scope);
        return isTrue(left) ? this.value(expr.right, scope) : left;
      }
      case 'or': {
        const left = this.value(expr.left, scope);
        return isTrue(left) ? left : this.value(expr.right, scope);
      }
      case '==':
        return this.value(expr.left, scope) === this.value(expr.right, scope);
      case '!=':
        return this.value(expr.left, scope) !== this.value(expr.right, scope);
      case 'filter': {
        const filter = Object.hasOwn(FILTERS, expr.name) ? FILTERS[expr.name] : undefined;
        if (filter === undefined) throw this.error(expr.pos, `there is no filter called "${expr.name}"`);
        const input = this.value(expr.input, scope);
        const arg = expr.arg === null ? undefined : this.value(expr.arg, scope);
        try {
          return filter(input, arg);
        } catch (error) {
          throw this.error(expr.pos, `"${expr.name}" ${/** @type {Error} */ (error).message}`);
        }
      }
    }
  }

  /**
   * A misspelt first name is an error. A missing field further along is empty,
   * so that optional details do not each need an `if`.
   * @param {string[]} parts
   * @param {Position} pos
   * @param {Scope} scope
   * @returns {unknown}
   */
  path(parts, pos, scope) {
    const [first, ...rest] = parts;
    if (first === undefined || !Object.hasOwn(scope, first)) throw this.error(pos, `there is nothing called "${first}" here`);
    /** @type {unknown} */
    let value = scope[first];
    for (const part of rest) {
      if (value === null || typeof value !== 'object' || value instanceof SafeHtml || !Object.hasOwn(value, part)) return undefined;
      value = /** @type {Record<string, unknown>} */ (value)[part];
    }
    return value;
  }
}

/**
 * Empty text, empty lists, zero and missing values count as false.
 * @param {unknown} value
 */
export function isTrue(value) {
  if (value instanceof SafeHtml) return value.html !== '';
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}
