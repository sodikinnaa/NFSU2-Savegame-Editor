// Procedural PNG icon generator for the Chrome extension build.
// Zero dependencies: a tiny RGBA PNG encoder on top of node:zlib.
//
// Usage:
//   import { writeIcons } from './extension-icons.mjs';
//   writeIcons('/abs/path/to/dist-extension/icons');
// or directly:
//   node scripts/extension-icons.mjs <outDir>

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

export const ICON_SIZES = [16, 32, 48, 128];

// ---------------------------------------------------------------------------
// PNG encoder
// ---------------------------------------------------------------------------

// Standard CRC-32 (polynomial 0xEDB88320) lookup table, as used by PNG chunks.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// One PNG chunk: length (BE u32) + type + data + CRC over (type + data).
function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

// Encode straight (non-premultiplied) RGBA 8-bit pixels into a PNG buffer.
function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter method: adaptive (we use filter type 0 on every row)
  ihdr[12] = 0; // interlace: none

  // Each scanline is prefixed with its filter type byte (0 = None).
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Drawing (all geometry in normalized 0..1 coordinates)
// ---------------------------------------------------------------------------

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const BG_TOP = hex('#1d2028');
const BG_BOTTOM = hex('#14161b');
const ORANGE = hex('#ff8a00');
const RED = hex('#e8263c');

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

// Rounded square filling the whole canvas.
const CORNER_RADIUS = 0.22;
function inRoundedSquare(x, y) {
  const half = 0.5 - CORNER_RADIUS;
  const dx = Math.max(Math.abs(x - 0.5) - half, 0);
  const dy = Math.max(Math.abs(y - 0.5) - half, 0);
  return dx * dx + dy * dy <= CORNER_RADIUS * CORNER_RADIUS;
}

// A bold ">" chevron as a concave hexagon. `tipX` is the inner tip,
// `w` the horizontal arm length, `h` the half height, `t` the stroke width.
function chevron(tipX, w, h, t) {
  const cy = 0.5;
  return [
    [tipX - w, cy - h],
    [tipX - w + t, cy - h],
    [tipX + t, cy],
    [tipX - w + t, cy + h],
    [tipX - w, cy + h],
    [tipX, cy],
  ];
}

// Two chevrons, stroke 0.15 and spacing 0.25 leave a 0.10 gap (1.6px at 16px).
const CHEV_W = 0.26;
const CHEV_H = 0.27;
const CHEV_T = 0.15;
const CHEV_GAP = 0.25;
const GROUP_LEFT = 0.5 - (CHEV_W + CHEV_T + CHEV_GAP) / 2; // center the pair
const GROUP_WIDTH = CHEV_W + CHEV_T + CHEV_GAP;
const CHEVRONS = [
  chevron(GROUP_LEFT + CHEV_W, CHEV_W, CHEV_H, CHEV_T),
  chevron(GROUP_LEFT + CHEV_W + CHEV_GAP, CHEV_W, CHEV_H, CHEV_T),
];

// Even-odd ray casting; correct for simple concave polygons.
function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// Color of a single sample point, or null when outside the icon shape.
function sample(x, y) {
  if (!inRoundedSquare(x, y)) return null;
  for (const poly of CHEVRONS) {
    if (inPolygon(x, y, poly)) {
      // Orange on the trailing edge to red on the leading edge, slight diagonal.
      const g = clamp01((x - GROUP_LEFT) / GROUP_WIDTH + (y - 0.5) * 0.25);
      return mix(ORANGE, RED, g);
    }
  }
  return mix(BG_TOP, BG_BOTTOM, y);
}

// Render one icon with SS x SS supersampling, averaging in premultiplied space.
const SS = 4;
function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const n = SS * SS;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = sample((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a += 1;
          }
        }
      }
      const i = (py * size + px) * 4;
      if (a > 0) {
        // Un-premultiply: color is the mean over covered samples only.
        rgba[i] = Math.round(r / a);
        rgba[i + 1] = Math.round(g / a);
        rgba[i + 2] = Math.round(b / a);
        rgba[i + 3] = Math.round((a / n) * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Write icon-16.png, icon-32.png, icon-48.png and icon-128.png into outDir.
 * @param {string} outDir absolute path to the output folder
 * @returns {string[]} the filenames written
 */
export function writeIcons(outDir) {
  mkdirSync(outDir, { recursive: true });
  const files = [];
  for (const size of ICON_SIZES) {
    const name = `icon-${size}.png`;
    writeFileSync(join(outDir, name), renderIcon(size));
    files.push(name);
  }
  return files;
}

// Allow direct execution: node scripts/extension-icons.mjs <outDir>
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = process.argv[2];
  if (!target) {
    console.error('Usage: node scripts/extension-icons.mjs <outDir>');
    process.exit(1);
  }
  const outDir = resolve(target);
  const files = writeIcons(outDir);
  console.log(`Wrote ${files.length} icons to ${outDir}: ${files.join(', ')}`);
}
