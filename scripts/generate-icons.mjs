import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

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

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(typeStr, dataBuf) {
  const typeBuf = Buffer.from(typeStr, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(dataBuf.length, 0);

  const crcInput = Buffer.concat([typeBuf, dataBuf]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
}

function encodeRgbaToPng(width, height, rgbaBuffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA color type
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const rawScanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    rawScanlines[rowStart] = 0; // Filter type 0 (None)
    rgbaBuffer.copy(rawScanlines, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(rawScanlines, { level: 9 });

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Sample normalized [0, 1] x [0, 1] coordinate for crisp vector-like radar badge icon
function sampleIconColor(nx, ny) {
  const cx = 0.5;
  const cy = 0.5;
  const dx = nx - cx;
  const dy = ny - cy;

  // Rounded squircle background bounds
  const half = 0.44;
  const radius = 0.14;
  const qx = Math.max(Math.abs(dx) - (half - radius), 0);
  const qy = Math.max(Math.abs(dy) - (half - radius), 0);
  const distRoundedRect = Math.hypot(qx, qy) - radius;

  if (distRoundedRect > 0) {
    return [0, 0, 0, 0];
  }

  // Deep slate-navy to cyan-blue diagonal gradient background
  const t = Math.min(1, Math.max(0, (nx * 0.55 + ny * 0.75)));
  let r = Math.round(12 + t * 14);
  let g = Math.round(22 + t * 38);
  let b = Math.round(44 + t * 68);
  let a = 255;

  // Subtle glowing inner border
  if (distRoundedRect > -0.025) {
    r = Math.min(255, r + 40);
    g = Math.min(255, g + 115);
    b = Math.min(255, b + 165);
  }

  const distCenter = Math.hypot(dx, dy);

  // Radar sweep sector (top-right quadrant glow)
  const angle = Math.atan2(dy, dx); // [-PI, PI]
  if (distCenter < 0.31 && angle > -1.25 && angle < -0.15) {
    const sweepStrength = (1 - Math.abs(angle + 0.7) / 0.6) * (1 - distCenter / 0.34);
    if (sweepStrength > 0) {
      r = Math.round(r + 20 * sweepStrength);
      g = Math.round(g + 165 * sweepStrength);
      b = Math.round(b + 210 * sweepStrength);
    }
  }

  // Outer & inner radar rings (#38bdf8 sky-cyan)
  const ring1 = Math.abs(distCenter - 0.29);
  const ring2 = Math.abs(distCenter - 0.17);
  if (ring1 < 0.024 || ring2 < 0.02) {
    r = 56;
    g = 189;
    b = 248;
  }

  // Crosshair axes
  if (distCenter < 0.31 && (Math.abs(dx) < 0.014 || Math.abs(dy) < 0.014)) {
    r = Math.round((r + 56) / 2);
    g = Math.round((g + 189) / 2);
    b = Math.round((b + 248) / 2);
  }

  // Center core pulse (#f8fafc)
  if (distCenter < 0.055) {
    r = 248;
    g = 250;
    b = 252;
  }

  // Detected egress beacon dot in upper-right (#10b981 emerald green)
  const dotDist = Math.hypot(nx - 0.66, ny - 0.34);
  if (dotDist < 0.072) {
    r = 16;
    g = 185;
    b = 129;
  } else if (dotDist < 0.095) {
    r = 52;
    g = 211;
    b = 153;
  }

  return [r, g, b, a];
}

function renderSupersampledIcon(size) {
  const ss = 4; // 4x4 supersampling anti-aliasing
  const buf = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const nx = (x + (sx + 0.5) / ss) / size;
          const ny = (y + (sy + 0.5) / ss) / size;
          const [r, g, b, a] = sampleIconColor(nx, ny);
          rSum += r * (a / 255);
          gSum += g * (a / 255);
          bSum += b * (a / 255);
          aSum += a;
        }
      }

      const samples = ss * ss;
      const outA = Math.round(aSum / samples);
      const idx = (y * size + x) * 4;
      if (outA === 0) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
      } else {
        const alphaNorm = aSum / 255;
        buf[idx] = Math.min(255, Math.round(rSum / alphaNorm));
        buf[idx + 1] = Math.min(255, Math.round(gSum / alphaNorm));
        buf[idx + 2] = Math.min(255, Math.round(bSum / alphaNorm));
        buf[idx + 3] = outA;
      }
    }
  }

  return encodeRgbaToPng(size, size, buf);
}

export function generateIcons(targetIconsDir) {
  fs.mkdirSync(targetIconsDir, { recursive: true });
  const sizes = [16, 32, 48, 128];
  const written = [];
  for (const size of sizes) {
    const filePath = path.join(targetIconsDir, `icon-${size}.png`);
    const pngBuf = renderSupersampledIcon(size);
    fs.writeFileSync(filePath, pngBuf);
    written.push(filePath);
  }
  return written;
}
