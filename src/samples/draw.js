/**
 * Draws the sample pictures. They are made here, in code, so that the project
 * ships no picture files and there is no question about who owns them.
 */

import { crc32, deflateSync } from 'node:zlib';

/** @typedef {[number, number, number]} Color */

/** @type {Record<'ink' | 'blue' | 'yellow' | 'fog' | 'steel' | 'white', Color>} */
const C = {
  ink: [21, 35, 59],
  blue: [23, 70, 196],
  yellow: [255, 207, 63],
  fog: [226, 233, 243],
  steel: [139, 153, 176],
  white: [255, 255, 255],
};

/** A picture that shapes are painted on, with smooth edges. */
export class Canvas {
  /**
   * @param {number} width
   * @param {number} height
   * @param {Color} background
   */
  constructor(width, height, background) {
    this.width = width;
    this.height = height;
    this.pixels = new Float32Array(width * height * 3);
    for (let i = 0; i < this.pixels.length; i++) this.pixels[i] = /** @type {number} */ (background[i % 3]);
  }

  /**
   * Paints every point where `distance` is below zero.
   * @param {[number, number, number, number]} box left, top, right, bottom
   * @param {Color} color
   * @param {(x: number, y: number) => number} distance
   */
  paint([left, top, right, bottom], color, distance) {
    const { width, height, pixels } = this;
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, bottom + 1); y++) {
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, right + 1); x++) {
        const cover = Math.min(1, Math.max(0, 0.5 - distance(x + 0.5, y + 0.5)));
        if (cover === 0) continue;
        const at = (y * width + x) * 3;
        for (let c = 0; c < 3; c++) {
          const old = /** @type {number} */ (pixels[at + c]);
          pixels[at + c] = old + (/** @type {number} */ (color[c]) - old) * cover;
        }
      }
    }
  }

  /** @param {number} x @param {number} y @param {number} r @param {Color} color */
  disc(x, y, r, color) {
    this.paint([x - r - 1, y - r - 1, x + r + 1, y + r + 1], color, (px, py) => Math.hypot(px - x, py - y) - r);
  }

  /** @param {number} x @param {number} y @param {number} r @param {number} thick @param {Color} color */
  ring(x, y, r, thick, color) {
    const o = r + thick;
    this.paint([x - o, y - o, x + o, y + o], color, (px, py) => Math.abs(Math.hypot(px - x, py - y) - r) - thick / 2);
  }

  /** @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 @param {number} thick @param {Color} color */
  line(x1, y1, x2, y2, thick, color) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length2 = dx * dx + dy * dy || 1;
    const box = /** @type {[number, number, number, number]} */ ([
      Math.min(x1, x2) - thick, Math.min(y1, y2) - thick, Math.max(x1, x2) + thick, Math.max(y1, y2) + thick,
    ]);
    this.paint(box, color, (px, py) => {
      const t = Math.min(1, Math.max(0, ((px - x1) * dx + (py - y1) * dy) / length2));
      return Math.hypot(px - x1 - t * dx, py - y1 - t * dy) - thick / 2;
    });
  }

  /** @param {number} x @param {number} y @param {number} w @param {number} h @param {Color} color */
  rect(x, y, w, h, color) {
    this.paint([x, y, x + w, y + h], color, (px, py) => Math.max(x - px, px - x - w, y - py, py - y - h));
  }

  /** @returns {Buffer} a PNG file */
  toPng() {
    const { width, height, pixels } = this;
    const rows = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
      const row = y * (width * 3 + 1) + 1;
      for (let i = 0; i < width * 3; i++) rows[row + i] = Math.round(/** @type {number} */ (pixels[y * width * 3 + i]));
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([
      Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
      pngChunk('IHDR', header),
      pngChunk('IDAT', deflateSync(rows)),
      pngChunk('IEND', Buffer.alloc(0)),
    ]);
  }
}

/**
 * @param {string} type
 * @param {Buffer} data
 */
function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/**
 * @param {Canvas} c
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {number} spokes
 */
function wheel(c, x, y, r, spokes) {
  for (let i = 0; i < spokes; i++) {
    // Spokes leave the hub at an angle, two one way and two the other.
    const a = (i / spokes) * Math.PI * 2;
    const b = a + (i % 4 < 2 ? 0.9 : -0.9);
    c.line(x + Math.cos(b) * r * 0.1, y + Math.sin(b) * r * 0.1, x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.012, C.steel);
  }
  c.ring(x, y, r, r * 0.14, C.ink);
  c.ring(x, y, r * 0.9, r * 0.05, C.white);
  c.disc(x, y, r * 0.12, C.ink);
  c.disc(x, y, r * 0.05, C.yellow);
}

/** @type {Record<string, () => Buffer>} */
export const PICTURES = {
  'bike-in-the-shed'() {
    const c = new Canvas(1280, 720, C.yellow);
    c.rect(0, 590, 1280, 130, C.ink);
    const [bx, by, r] = [420, 450, 140];
    const fx = 860;
    wheel(c, bx, by, r, 28);
    wheel(c, fx, by, r, 28);
    const tube = 20;
    c.line(bx, by, 600, 455, tube, C.blue);
    c.line(bx, by, 545, 275, tube * 0.8, C.blue);
    c.line(600, 455, 535, 235, tube, C.blue);
    c.line(555, 290, 795, 265, tube, C.blue);
    c.line(600, 455, 800, 290, tube, C.blue);
    c.line(785, 225, fx, by, tube * 0.9, C.ink);
    c.line(785, 225, 770, 195, tube * 0.7, C.ink);
    c.line(770, 195, 850, 190, tube * 0.8, C.ink);
    c.line(490, 228, 585, 222, 26, C.ink);
    c.ring(600, 455, 44, 12, C.ink);
    c.line(600, 455, 645, 515, 13, C.ink);
    c.line(622, 520, 672, 514, 14, C.ink);
    return c.toPng();
  },
  'wheel-in-the-stand'() {
    const c = new Canvas(1280, 800, C.fog);
    c.rect(0, 690, 1280, 110, C.blue);
    c.line(470, 700, 600, 380, 34, C.blue);
    c.line(810, 700, 680, 380, 34, C.blue);
    wheel(c, 640, 370, 300, 36);
    c.line(560, 90, 560, 30, 16, C.yellow);
    c.line(720, 90, 720, 30, 16, C.yellow);
    c.line(500, 30, 780, 30, 20, C.yellow);
    return c.toPng();
  },
  'chain-links'() {
    const c = new Canvas(1280, 560, C.blue);
    const y = (/** @type {number} */ i) => 280 + Math.sin(i * 0.75) * 90;
    for (let i = -1; i < 9; i++) c.line(80 + i * 140, y(i), 80 + (i + 1) * 140, y(i + 1), i % 2 ? 84 : 66, i % 2 ? C.yellow : C.ink);
    for (let i = -1; i < 10; i++) {
      c.disc(80 + i * 140, y(i), 26, C.white);
      c.disc(80 + i * 140, y(i), 14, C.ink);
    }
    return c.toPng();
  },
  'spanner-wall'() {
    const c = new Canvas(1280, 720, C.ink);
    for (let x = 40; x < 1280; x += 60) for (let y = 40; y < 720; y += 60) c.disc(x, y, 4, C.blue);
    [0, 1, 2, 3, 4].forEach((i) => {
      const x = 220 + i * 210;
      const size = 1 - i * 0.12;
      const top = 150;
      const bottom = top + 420 * size;
      const color = i === 2 ? C.yellow : C.fog;
      c.line(x, top, x, bottom, 44 * size, color);
      c.disc(x, top, 62 * size, color);
      c.line(x, top - 90 * size, x, top - 8, 46 * size, C.ink);
      c.ring(x, bottom, 40 * size, 30 * size, color);
    });
    return c.toPng();
  },
};
