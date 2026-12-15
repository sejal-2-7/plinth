/**
 * The theme language, part one: text in, syntax tree out.
 *
 *   {{ post.title }}                       print a value, always escaped
 *   {{ post.date | date }}                 pass it through a filter
 *   {% if a and not b %} {% elsif c %} {% else %} {% end %}
 *   {% for post in posts %} {% else %} {% end %}
 *   {% include "card" post=item %}         print another template
 *   {% layout "base" %}                    wrap this template in another one
 *   {# a note #}
 */

/** @typedef {{ line: number, column: number }} Position */

/**
 * @typedef {{ kind: 'literal', value: string | number | boolean }
 *   | { kind: 'path', parts: string[], pos: Position }
 *   | { kind: 'filter', name: string, input: Expr, arg: Expr | null, pos: Position }
 *   | { kind: 'not', value: Expr }
 *   | { kind: 'and' | 'or' | '==' | '!=', left: Expr, right: Expr }} Expr
 */
/**
 * @typedef {{ kind: 'text', text: string }
 *   | { kind: 'print', value: Expr, pos: Position }
 *   | { kind: 'if', branches: { test: Expr, body: Node[] }[], otherwise: Node[] }
 *   | { kind: 'for', name: string, list: Expr, body: Node[], otherwise: Node[], pos: Position }
 *   | { kind: 'include', template: string, args: { name: string, value: Expr }[], pos: Position }} Node
 */
/** @typedef {{ name: string, layout: string | null, nodes: Node[] }} Template */

/** A mistake in a theme file, with the place where it is. */
export class TemplateError extends Error {
  /**
   * @param {string} template
   * @param {Position} pos
   * @param {string} message
   */
  constructor(template, pos, message) {
    super(`${template}.html line ${pos.line}, column ${pos.column}: ${message}`);
    this.name = 'TemplateError';
    this.template = template;
    this.pos = pos;
  }
}

/** @typedef {{ kind: 'text' | 'print' | 'tag', text: string, start: number }} Chunk */

/**
 * @param {string} name
 * @param {string} source
 * @returns {Template}
 */
export function parseTemplate(name, source) {
  return new TemplateParser(name, source.replace(/\r\n?/g, '\n')).parse();
}

class TemplateParser {
  /**
   * @param {string} name
   * @param {string} source
   */
  constructor(name, source) {
    this.name = name;
    this.source = source;
    /** @type {string | null} */
    this.layout = null;
    this.chunks = this.split();
    this.next = 0;
  }

  /**
   * @param {number} offset
   * @returns {Position}
   */
  position(offset) {
    const before = this.source.slice(0, offset);
    return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') };
  }

  /**
   * @param {number} offset
   * @param {string} message
   */
  error(offset, message) {
    return new TemplateError(this.name, this.position(offset), message);
  }

  /** @returns {Chunk[]} */
  split() {
    const { source } = this;
    /** @type {Chunk[]} */
    const chunks = [];
    const open = /\{\{|\{%|\{#/g;
    let at = 0;
    for (;;) {
      open.lastIndex = at;
      const match = open.exec(source);
      if (match === null) break;
      const start = match.index;
      const close = match[0] === '{{' ? '}}' : match[0] === '{%' ? '%}' : '#}';
      const end = match[0] === '{#' ? source.indexOf(close, start + 2) : this.findClose(start + 2, close);
      if (end === -1) throw this.error(start, `"${match[0]}" is never closed with "${close}"`);
      let textEnd = start;
      let resume = end + 2;
      if (match[0] !== '{{') {
        // A tag or note alone on its line takes the whole line with it.
        const lineStart = source.lastIndexOf('\n', start - 1) + 1;
        const lineEnd = /^[ \t]*(?:\n|$)/.exec(source.slice(resume));
        if (lineStart >= at && lineEnd && /^[ \t]*$/.test(source.slice(lineStart, start))) {
          textEnd = lineStart;
          resume += lineEnd[0].length;
        }
      }
      if (textEnd > at) chunks.push({ kind: 'text', text: source.slice(at, textEnd), start: at });
      if (match[0] !== '{#') {
        chunks.push({ kind: match[0] === '{{' ? 'print' : 'tag', text: source.slice(start + 2, end), start: start + 2 });
      }
      at = resume;
    }
    if (at < source.length) chunks.push({ kind: 'text', text: source.slice(at), start: at });
    return chunks;
  }

  /**
   * Finds the closing mark, skipping over any that sit inside quotes.
   * @param {number} from
   * @param {string} close
   */
  findClose(from, close) {
    for (let i = from; i < this.source.length; i++) {
      if (this.source.startsWith(close, i)) return i;
      if (this.source[i] === '"') {
        i = this.source.indexOf('"', i + 1);
        if (i === -1) return -1;
      }
    }
    return -1;
  }

  /** @returns {Template} */
  parse() {
    const { nodes, stop } = this.block([]);
    if (stop !== null) throw this.error(stop.start, `"${stop.word}" has nothing to close`);
    return { name: this.name, layout: this.layout, nodes };
  }

  /**
   * Reads nodes until one of the given tags, or the end of the file.
   * @param {string[]} until
   * @returns {{ nodes: Node[], stop: { word: string, expr: ExprParser, start: number } | null }}
   */
  block(until) {
    /** @type {Node[]} */
    const nodes = [];
    while (this.next < this.chunks.length) {
      const chunk = /** @type {Chunk} */ (this.chunks[this.next++]);
      if (chunk.kind === 'text') {
        nodes.push({ kind: 'text', text: chunk.text });
        continue;
      }
      const expr = new ExprParser(this, chunk);
      if (chunk.kind === 'print') {
        nodes.push({ kind: 'print', value: expr.whole(), pos: this.position(chunk.start) });
        continue;
      }
      const word = expr.word('a tag name');
      if (until.includes(word) || word === 'end' || word === 'else' || word === 'elsif') {
        if (!until.includes(word)) throw this.error(chunk.start, `"${word}" does not belong here`);
        return { nodes, stop: { word, expr, start: chunk.start } };
      }
      const node = this.tag(word, expr, chunk, nodes);
      if (node) nodes.push(node);
    }
    return { nodes, stop: null };
  }

  /**
   * @param {string} word
   * @param {ExprParser} expr
   * @param {Chunk} chunk
   * @param {Node[]} before
   * @returns {Node | null}
   */
  tag(word, expr, chunk, before) {
    const pos = this.position(chunk.start);
    switch (word) {
      case 'if':
        return this.ifTag(expr, chunk);
      case 'for': {
        const name = expr.word('a name');
        if (expr.word('"in"') !== 'in') throw this.error(chunk.start, 'write this as {% for item in list %}');
        const list = expr.whole();
        const body = this.block(['else', 'end']);
        /** @type {Node[]} */
        let otherwise = [];
        let { stop } = body;
        if (stop?.word === 'else') {
          stop.expr.finish();
          ({ nodes: otherwise, stop } = this.block(['end']));
        }
        if (stop === null) throw this.error(chunk.start, '"for" is never closed with {% end %}');
        stop.expr.finish();
        return { kind: 'for', name, list, body: body.nodes, otherwise, pos };
      }
      case 'include': {
        const template = expr.quoted();
        const args = [];
        while (!expr.done()) {
          const name = expr.word('a name');
          expr.symbol('=');
          args.push({ name, value: expr.or() });
        }
        return { kind: 'include', template, args, pos };
      }
      case 'layout':
        if (this.layout !== null) throw this.error(chunk.start, 'a template can have only one layout');
        if (before.some((n) => n.kind !== 'text' || n.text.trim() !== '')) {
          throw this.error(chunk.start, '"layout" must come before everything else');
        }
        this.layout = expr.quoted();
        expr.finish();
        return null;
      default:
        throw this.error(chunk.start, `there is no tag called "${word}"`);
    }
  }

  /**
   * @param {ExprParser} first
   * @param {Chunk} chunk
   * @returns {Node}
   */
  ifTag(first, chunk) {
    const branches = [];
    let test = first.whole();
    for (;;) {
      const { nodes: body, stop } = this.block(['elsif', 'else', 'end']);
      if (stop === null) throw this.error(chunk.start, '"if" is never closed with {% end %}');
      branches.push({ test, body });
      if (stop.word === 'elsif') {
        test = stop.expr.whole();
        continue;
      }
      stop.expr.finish();
      if (stop.word === 'end') return { kind: 'if', branches, otherwise: [] };
      const last = this.block(['end']);
      if (last.stop === null) throw this.error(chunk.start, '"if" is never closed with {% end %}');
      last.stop.expr.finish();
      return { kind: 'if', branches, otherwise: last.nodes };
    }
  }
}

/** @typedef {{ kind: 'word' | 'string' | 'number' | 'symbol', text: string, at: number }} Token */

const TOKEN = /\s*(?:([A-Za-z_][A-Za-z0-9_]*)|"([^"]*)"|(\d+)|(==|!=|[|:.=()]))/y;

class ExprParser {
  /**
   * @param {TemplateParser} owner
   * @param {Chunk} chunk
   */
  constructor(owner, chunk) {
    this.owner = owner;
    this.end = chunk.start + chunk.text.trimEnd().length;
    /** @type {Token[]} */
    this.tokens = [];
    this.next = 0;
    const text = chunk.text.trimEnd();
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < text.length) {
      const from = TOKEN.lastIndex;
      const m = TOKEN.exec(text);
      if (m === null) {
        const at = from + (/^\s*/.exec(text.slice(from))?.[0].length ?? 0);
        throw owner.error(chunk.start + at, `did not expect "${text[at]}" here`);
      }
      const at = chunk.start + from + (/^\s*/.exec(m[0])?.[0].length ?? 0);
      if (m[1] !== undefined) this.tokens.push({ kind: 'word', text: m[1], at });
      else if (m[2] !== undefined) this.tokens.push({ kind: 'string', text: m[2], at });
      else if (m[3] !== undefined) this.tokens.push({ kind: 'number', text: m[3], at });
      else this.tokens.push({ kind: 'symbol', text: /** @type {string} */ (m[4]), at });
    }
  }

  done() {
    return this.next >= this.tokens.length;
  }

  /** @param {string} wanted */
  fail(wanted) {
    const token = this.tokens[this.next];
    const found = token ? `"${token.text}"` : 'the end of the tag';
    return this.owner.error(token ? token.at : this.end, `expected ${wanted} but found ${found}`);
  }

  finish() {
    if (!this.done()) throw this.fail('the end of the tag');
  }

  /**
   * @param {Token['kind']} kind
   * @param {string} text
   */
  accept(kind, text) {
    const token = this.tokens[this.next];
    if (token?.kind !== kind || token.text !== text) return false;
    this.next++;
    return true;
  }

  /** @param {string} wanted */
  word(wanted) {
    const token = this.tokens[this.next];
    if (token?.kind !== 'word') throw this.fail(wanted);
    this.next++;
    return token.text;
  }

  quoted() {
    const token = this.tokens[this.next];
    if (token?.kind !== 'string') throw this.fail('a name in quotes');
    this.next++;
    return token.text;
  }

  /** @param {string} text */
  symbol(text) {
    if (!this.accept('symbol', text)) throw this.fail(`"${text}"`);
  }

  /** @returns {Expr} */
  whole() {
    const expr = this.or();
    this.finish();
    return expr;
  }

  /** @returns {Expr} */
  or() {
    let left = this.and();
    while (this.accept('word', 'or')) left = { kind: 'or', left, right: this.and() };
    return left;
  }

  /** @returns {Expr} */
  and() {
    let left = this.not();
    while (this.accept('word', 'and')) left = { kind: 'and', left, right: this.not() };
    return left;
  }

  /** @returns {Expr} */
  not() {
    if (this.accept('word', 'not')) return { kind: 'not', value: this.not() };
    const left = this.filtered();
    if (this.accept('symbol', '==')) return { kind: '==', left, right: this.filtered() };
    if (this.accept('symbol', '!=')) return { kind: '!=', left, right: this.filtered() };
    return left;
  }

  /** @returns {Expr} */
  filtered() {
    let input = this.atom();
    while (this.accept('symbol', '|')) {
      const pos = this.here();
      const name = this.word('a filter name');
      const arg = this.accept('symbol', ':') ? this.atom() : null;
      input = { kind: 'filter', name, input, arg, pos };
    }
    return input;
  }

  here() {
    return this.owner.position(this.tokens[this.next]?.at ?? this.end);
  }

  /** @returns {Expr} */
  atom() {
    const token = this.tokens[this.next];
    if (token === undefined) throw this.fail('a value');
    if (this.accept('symbol', '(')) {
      const inner = this.or();
      this.symbol(')');
      return inner;
    }
    if (token.kind === 'symbol') throw this.fail('a value');
    const pos = this.here();
    this.next++;
    if (token.kind === 'string') return { kind: 'literal', value: token.text };
    if (token.kind === 'number') return { kind: 'literal', value: Number(token.text) };
    if (token.text === 'true' || token.text === 'false') return { kind: 'literal', value: token.text === 'true' };
    const parts = [token.text];
    while (this.accept('symbol', '.')) parts.push(this.word('a name'));
    return { kind: 'path', parts, pos };
  }
}
