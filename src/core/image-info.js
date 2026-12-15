/**
 * Reads the type and size of a picture from its first bytes. The file name is
 * never trusted. SVG is left out on purpose because an SVG file can hold scripts.
 */

/** @typedef {{ type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp', ext: 'png' | 'jpg' | 'gif' | 'webp', width: number, height: number }} ImageInfo */

/**
 * @param {Uint8Array} bytes
 * @returns {ImageInfo | null} null when this is not a picture we can use
 */
export function readImageInfo(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const info = readPng(view) ?? readGif(view) ?? readWebp(view) ?? readJpeg(view);
    return info !== null && info.width > 0 && info.height > 0 ? info : null;
  } catch (error) {
    if (error instanceof RangeError) return null; // the file ends too early
    throw error;
  }
}

/**
 * @param {DataView} view
 * @param {number} at
 * @param {string} expected
 */
function hasText(view, at, expected) {
  if (at + expected.length > view.byteLength) return false;
  for (let i = 0; i < expected.length; i++) {
    if (view.getUint8(at + i) !== expected.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * @param {DataView} view
 * @returns {ImageInfo | null}
 */
function readPng(view) {
  if (!hasText(view, 0, '\x89PNG\r\n\x1a\n') || !hasText(view, 12, 'IHDR')) return null;
  return { type: 'image/png', ext: 'png', width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * @param {DataView} view
 * @returns {ImageInfo | null}
 */
function readGif(view) {
  if (!hasText(view, 0, 'GIF87a') && !hasText(view, 0, 'GIF89a')) return null;
  return { type: 'image/gif', ext: 'gif', width: view.getUint16(6, true), height: view.getUint16(8, true) };
}

/**
 * @param {DataView} view
 * @returns {ImageInfo | null}
 */
function readWebp(view) {
  if (!hasText(view, 0, 'RIFF') || !hasText(view, 8, 'WEBP')) return null;
  /** @param {number} width @param {number} height @returns {ImageInfo} */
  const webp = (width, height) => ({ type: 'image/webp', ext: 'webp', width, height });
  if (hasText(view, 12, 'VP8X')) {
    const uint24 = (/** @type {number} */ at) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
    return webp(uint24(24) + 1, uint24(27) + 1);
  }
  if (hasText(view, 12, 'VP8L') && view.getUint8(20) === 0x2f) {
    const bits = view.getUint32(21, true);
    return webp((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (hasText(view, 12, 'VP8 ') && hasText(view, 23, '\x9d\x01\x2a')) {
    return webp(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
  }
  return null;
}

/**
 * Walks the JPEG segments until the frame header, which holds the size. Phones
 * often store a sideways picture plus a note to turn it, so that note is read too.
 * @param {DataView} view
 * @returns {ImageInfo | null}
 */
function readJpeg(view) {
  if (!hasText(view, 0, '\xff\xd8\xff')) return null;
  let sideways = false;
  let at = 2;
  while (at < view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1; // padding
      continue;
    }
    const length = view.getUint16(at + 2);
    if (length < 2) return null;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      const height = view.getUint16(at + 5);
      const width = view.getUint16(at + 7);
      const size = sideways ? { width: height, height: width } : { width, height };
      return { type: 'image/jpeg', ext: 'jpg', ...size };
    }
    if (marker === 0xda || marker === 0xd9) return null; // picture data before any frame header
    if (marker === 0xe1 && hasText(view, at + 4, 'Exif\0\0')) sideways = exifOrientation(view, at + 10) >= 5;
    at += 2 + length;
  }
  return null;
}

/**
 * @param {DataView} view
 * @param {number} tiff where the TIFF header starts
 * @returns {number} 1 to 8; 5 and above mean the picture is turned a quarter
 */
function exifOrientation(view, tiff) {
  const little = hasText(view, tiff, 'II');
  if (!little && !hasText(view, tiff, 'MM')) return 1;
  const ifd = tiff + view.getUint32(tiff + 4, little);
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const field = ifd + 2 + i * 12;
    if (view.getUint16(field, little) === 0x0112) return view.getUint16(field + 8, little);
  }
  return 1;
}
