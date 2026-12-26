import fs from 'node:fs';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const TOP_FACE = [[32, 9], [53, 20.5], [32, 32], [11, 20.5]];
const LEFT_FACE = [[11, 23], [30.5, 33.8], [30.5, 55], [11, 44.2]];
const RIGHT_FACE = [[53, 23], [33.5, 33.8], [33.5, 55], [53, 44.2]];

function sampleColor(u, v) {
  const distCore = Math.hypot(u - 32, v - 32);
  if (distCore <= 3.0) return [224, 242, 254];
  if (distCore <= 5.5) return [7, 10, 17];

  if (pointInPoly(u, v, TOP_FACE)) {
    const t = Math.max(0, Math.min(1, (u - 11) / 42));
    return [Math.round(56 + (34 - 56) * t), Math.round(189 + (211 - 189) * t), Math.round(248 + (238 - 248) * t)];
  }
  if (pointInPoly(u, v, RIGHT_FACE)) {
    const t = Math.max(0, Math.min(1, (v - 23) / 32));
    return [Math.round(52 + (5 - 52) * t), Math.round(211 + (150 - 211) * t), Math.round(153 + (105 - 153) * t)];
  }
  if (pointInPoly(u, v, LEFT_FACE)) {
    const t = Math.max(0, Math.min(1, (v - 23) / 32));
    return [Math.round(30 + (15 - 30) * t), Math.round(41 + (23 - 41) * t), Math.round(59 + (42 - 59) * t)];
  }
  return [7, 10, 17];
}

function writeIcon(size, outPath) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (const oy of [0.25, 0.75]) {
        for (const ox of [0.25, 0.75]) {
          const [sr, sg, sb] = sampleColor(((x + ox) / size) * 64, ((y + oy) / size) * 64);
          r += sr; g += sg; b += sb;
        }
      }
      const idx = rowOff + 1 + x * 4;
      raw[idx] = r >> 2;
      raw[idx + 1] = g >> 2;
      raw[idx + 2] = b >> 2;
      raw[idx + 3] = 255;
    }
  }

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([sig, makeChunk('IHDR', ihdr), makeChunk('IDAT', idat), makeChunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${size}x${size})`);
}

writeIcon(192, 'public/icon-192.png');
writeIcon(512, 'public/icon-512.png');
