/**
 * Undo and redo. Keeps whole states, which is cheap because edits share every
 * part that did not change.
 * @template T
 */
export class History {
  /**
   * @param {T} state
   * @param {{ limit?: number, pause?: number, now?: () => number }} [options]
   *   `pause` is how long, in ms, typing may stop and still be one undo step
   */
  constructor(state, { limit = 500, pause = 1000, now = () => Date.now() } = {}) {
    this.states = [state];
    this.at = 0;
    this.limit = limit;
    this.pause = pause;
    this.now = now;
    /** @type {{ key: string, time: number } | null} */
    this.open = null;
  }

  get current() {
    return /** @type {T} */ (this.states[this.at]);
  }

  get canUndo() {
    return this.at > 0;
  }

  get canRedo() {
    return this.at < this.states.length - 1;
  }

  /**
   * @param {T} state
   * @param {string} [key] changes in a row with the same key become one step
   */
  push(state, key) {
    const time = this.now();
    const joins = key !== undefined && this.open?.key === key && time - this.open.time < this.pause;
    if (joins) this.states[this.at] = state;
    else {
      this.states = [...this.states.slice(0, this.at + 1), state].slice(-this.limit);
      this.at = this.states.length - 1;
    }
    this.open = key === undefined ? null : { key, time };
  }

  /** Updates the current state without adding a step, for example to note where the caret is. */
  amend(/** @type {T} */ state) {
    this.states[this.at] = state;
  }

  undo() {
    this.open = null;
    if (this.canUndo) this.at--;
    return this.current;
  }

  redo() {
    this.open = null;
    if (this.canRedo) this.at++;
    return this.current;
  }
}
