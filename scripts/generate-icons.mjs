import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '..', 'public', 'icons');

/**
 * CRC32 計算テーブル
 */
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * 角丸矩形の符号付き距離関数（SDF）
 */
function roundedRectDist(px, py, size, radius) {
  const cx = size / 2;
  const cy = size / 2;
  const hx = size / 2 - radius;
  const hy = size / 2 - radius;
  const dx = Math.abs(px - cx) - hx;
  const dy = Math.abs(py - cy) - hy;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
}

/**
 * ピクセルが「D+」ロゴマーク内にあるか判定する（正規化座標 0..1）
 */
function isLogoPixel(u, v) {
  // 「D」の描画
  const dStroke = 0.085;
  const dLeft = u >= 0.19 && u <= 0.19 + dStroke && v >= 0.25 && v <= 0.75;
  const dTop = u >= 0.19 && u <= 0.37 && v >= 0.25 && v <= 0.25 + dStroke;
  const dBottom = u >= 0.19 && u <= 0.37 && v >= 0.75 - dStroke && v <= 0.75;
  const cx = 0.37;
  const cy = 0.5;
  const dist = Math.hypot((u - cx) / 0.21, (v - cy) / 0.25);
  const dCurve = u >= 0.37 && dist <= 1.0 && dist >= 0.64;

  // 「+」の描画
  const plusH = u >= 0.61 && u <= 0.85 && v >= 0.46 && v <= 0.54;
  const plusV = u >= 0.69 && u <= 0.77 && v >= 0.37 && v <= 0.63;

  return { isD: dLeft || dTop || dBottom || dCurve, isPlus: plusH || plusV };
}

/**
 * PNG バイナリを生成する
 */
function createIconPng(size) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((size * 4 + 1) * size);
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dist = roundedRectDist(x + 0.5, y + 0.5, size, radius);
      if (dist > 0.7) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const alpha = dist <= -0.5 ? 255 : Math.round(Math.max(0, Math.min(1, 0.7 - dist)) * 255);
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;

      // ディープネイビー〜ロイヤルのグラデーション背景
      let r = Math.round(11 + u * 16 + v * 6);
      let g = Math.round(24 + u * 30 + (1 - v) * 20);
      let b = Math.round(62 + u * 64 + (1 - v) * 32);

      // 外周のシアン光彩アーク
      const arcDist = Math.hypot(u - 0.5, v - 0.16);
      if (arcDist > 0.36 && arcDist < 0.44 && v < 0.34) {
        r = 0;
        g = 198;
        b = 255;
      }

      const { isD, isPlus } = isLogoPixel(u, v);
      if (isD) {
        r = 242;
        g = 247;
        b = 255;
      } else if (isPlus) {
        r = 0;
        g = 214;
        b = 255;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = alpha;
    }
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const filePath = path.join(outDir, `icon${size}.png`);
  fs.writeFileSync(filePath, createIconPng(size));
  console.log(`Generated ${filePath}`);
}
