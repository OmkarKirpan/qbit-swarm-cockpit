const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const msg = new Uint8Array(data.length + ecLen);
  msg.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
}

function bchFormatBits(ecLevelBits, mask) {
  const data = (ecLevelBits << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= (0x537 << (i - 10));
  }
  return ((data << 10) | rem) ^ 0x5412;
}

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  // Byte-mode QR versions 2–10 at error correction level L.
  const layouts = [
    [2, [34], 10, [6, 18]],
    [3, [55], 15, [6, 22]],
    [4, [80], 20, [6, 26]],
    [5, [108], 26, [6, 30]],
    [6, [68, 68], 18, [6, 34]],
    [7, [78, 78], 20, [6, 22, 38]],
    [8, [97, 97], 24, [6, 24, 42]],
    [9, [116, 116], 30, [6, 26, 46]],
    [10, [68, 68, 69, 69], 18, [6, 28, 50]]
  ];
  const layout = layouts.find(([version, blocks]) =>
    bytes.length <= blocks.reduce((total, length) => total + length, 0) - (version < 10 ? 2 : 3)
  );
  if (!layout) return null;
  const [version, blockSizes, ecCw, alignment] = layout;
  const size = version * 4 + 17;
  const dataCw = blockSizes.reduce((total, length) => total + length, 0);

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = dataCw * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(dataCw);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    codewords[i] = v;
  }
  let padToggle = true;
  for (let i = bits.length / 8; i < dataCw; i++) {
    codewords[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }

  let blockOffset = 0;
  const dataBlocks = blockSizes.map(length => {
    const block = codewords.subarray(blockOffset, blockOffset + length);
    blockOffset += length;
    return block;
  });
  const eccBlocks = dataBlocks.map(block => rsEncode(block, ecCw));
  const allBits = [];
  for (const blocks of [dataBlocks, eccBlocks]) {
    for (let i = 0; i < blocks.at(-1).length; i++) {
      for (const block of blocks) {
        if (i < block.length) {
          for (let bit = 7; bit >= 0; bit--) allBits.push((block[i] >> bit) & 1);
        }
      }
    }
  }

  const grid = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setModule = (r, c, val) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = val ? 1 : 0;
      reserved[r][c] = 1;
    }
  };

  const placeFinder = (top, left) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setModule(top + r, left + c, inOuter && ((r === 0 || r === 6 || c === 0 || c === 6) || inCore));
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  for (const row of alignment) {
    for (const col of alignment) {
      if ((row === 6 && (col === 6 || col === size - 7)) || (row === size - 7 && col === 6)) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          setModule(row + r, col + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
        }
      }
    }
  }

  if (version >= 7) {
    let remainder = version << 12;
    for (let i = 17; i >= 12; i--) {
      if ((remainder >> i) & 1) remainder ^= 0x1f25 << (i - 12);
    }
    const versionBits = (version << 12) | remainder;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + i % 3;
      const b = Math.floor(i / 3);
      const bit = (versionBits >> i) & 1;
      setModule(b, a, bit);
      setModule(a, b, bit);
    }
  }

  setModule(size - 8, 8, 1);
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = 1;
    if (!reserved[i][8]) reserved[i][8] = 1;
  }
  for (let i = 0; i < 8; i++) {
    if (!reserved[8][size - 1 - i]) reserved[8][size - 1 - i] = 1;
    if (!reserved[size - 1 - i][8]) reserved[size - 1 - i][8] = 1;
  }

  const mask = 0;
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = upward ? (size - 1 - step) : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (!reserved[r][c]) {
          const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
          grid[r][c] = ((r + c) % 2 === 0) ? (bit ^ 1) : bit;
        }
      }
    }
    upward = !upward;
  }

  const fmt = bchFormatBits(0b01, mask);
  const fmtCoordsA = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> (14 - i)) & 1;
    const [ra, ca] = fmtCoordsA[i];
    grid[ra][ca] = bit;
    if (i < 7) grid[size - 1 - i][8] = bit;
    else grid[8][size - 15 + i] = bit;
  }

  return grid;
}

export function renderQrToCanvas(canvas, text, darkColor = '#000000', lightColor = '#ffffff') {
  if (!canvas || !text) return false;
  const matrix = encodeQrMatrix(text);
  if (!matrix) return false;
  const quiet = 4;
  const modules = matrix.length + quiet * 2;
  const scale = 5;
  const px = modules * scale;
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = lightColor;
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = darkColor;
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix.length; c++) {
      if (matrix[r][c] === 1) {
        ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
      }
    }
  }
  return true;
}
