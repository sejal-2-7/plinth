import assert from 'node:assert/strict';
import test from 'node:test';
import { readImageInfo } from '../src/core/image-info.js';
import { Canvas, PICTURES } from '../src/samples/draw.js';

const bytes = (/** @type {string} */ latin1) => new Uint8Array(Buffer.from(latin1, 'latin1'));
const size = (/** @type {Uint8Array} */ data) => {
  const info = readImageInfo(data);
  return info && `${info.ext} ${info.width}x${info.height}`;
};

const JPEG_START = '\xff\xd8\xff\xe0\x00\x04ab';
const FRAME = '\xff\xc2\x00\x11\x08\x01\x2c\x02\x58';
/** @param {number} turn */
const exif = (turn) => `\xff\xe1\x00\x22Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0${String.fromCharCode(turn)}\0\0\0\0\0\0\0`;

const FILES = {
  'gif 258x3': bytes('GIF89a\x02\x01\x03\x00'),
  'webp 100x50': bytes('RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\0\0\0\0\x63\0\0\x31\0\0'),
  'webp 16x9': bytes('RIFF\0\0\0\0WEBPVP8L\0\0\0\0\x2f\x0f\x00\x02\x00'),
  'webp 320x240': bytes('RIFF\0\0\0\0WEBPVP8 \0\0\0\0\0\0\0\x9d\x01\x2a\x40\x01\xf0\x00'),
  'jpg 600x300': bytes(JPEG_START + FRAME),
};

test('reads the size of each kind of picture', () => {
  assert.equal(size(new Canvas(7, 5, [0, 0, 0]).toPng()), 'png 7x5');
  for (const [expected, data] of Object.entries(FILES)) assert.equal(size(data), expected);
});

test('a photo stored sideways has its sides swapped', () => {
  assert.equal(size(bytes(`\xff\xd8${exif(6)}${FRAME}`)), 'jpg 300x600');
  assert.equal(size(bytes(`\xff\xd8${exif(3)}${FRAME}`)), 'jpg 600x300');
});

test('other files, and files that end early, are refused', () => {
  for (const text of ['', 'hello', '<svg xmlns="http://www.w3.org/2000/svg"/>', '\xff\xd8\xff\xda\x00\x08', 'GIF89a\0\0\0\0']) {
    assert.equal(readImageInfo(bytes(text)), null);
  }
  for (const data of Object.values(FILES)) {
    for (let n = 0; n < data.length; n++) assert.equal(readImageInfo(data.slice(0, n)), null);
  }
});

test('the sample pictures are valid', () => {
  for (const draw of Object.values(PICTURES)) assert.equal(readImageInfo(draw())?.width, 1280);
});
