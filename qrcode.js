/**
 * 零外部依赖 ISO/IEC 18004 标准 QR Code SVG 生成器 (支持 Byte 模式, Version 1~10, ECC Level L)
 * 用于在离线或纯局域网环境下生成手机/iPad 相机可直接识别的连接二维码
 */
(function (global) {
  // Capacities for ECC Level L (Byte mode): [version]: { totalCodewords, ecCodewordsPerBlock, numBlocks, maxBytes }
  const VERSION_TABLE = [
    null,
    { total: 26, ec: 7, blocks: 1, maxBytes: 17 },
    { total: 44, ec: 10, blocks: 1, maxBytes: 32 },
    { total: 70, ec: 15, blocks: 1, maxBytes: 53 },
    { total: 100, ec: 20, blocks: 1, maxBytes: 78 },
    { total: 134, ec: 26, blocks: 1, maxBytes: 106 },
    { total: 172, ec: 18, blocks: 2, maxBytes: 134 }
  ];

  const ALIGNMENT_POS = [
    [],
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34]
  ];

  // GF(256) tables for Reed-Solomon (primitive polynomial 0x11d)
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function polyMul(p, q) {
    const res = new Uint8Array(p.length + q.length - 1);
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        res[i + j] ^= gfMul(p[i], q[j]);
      }
    }
    return res;
  }

  function rsGeneratorPoly(degree) {
    let g = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      g = polyMul(g, new Uint8Array([1, EXP[i]]));
    }
    return g;
  }

  function rsRemainder(data, degree) {
    const gen = rsGeneratorPoly(degree);
    const res = new Uint8Array(degree);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      res.copyWithin(0, 1);
      res[degree - 1] = 0;
      for (let j = 0; j < degree; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return res;
  }

  function encodeData(text) {
    const bytes = new TextEncoder().encode(text);
    let ver = 1;
    while (ver < VERSION_TABLE.length && bytes.length > VERSION_TABLE[ver].maxBytes) {
      ver++;
    }
    if (ver >= VERSION_TABLE.length) throw new Error('QR URL too long');
    const info = VERSION_TABLE[ver];
    const dataCodewordsCount = info.total - info.ec * info.blocks;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Byte mode indicator = 0100
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);

    const maxDataBits = dataCodewordsCount * 8;
    const terminator = Math.min(4, maxDataBits - bits.length);
    pushBits(0, terminator);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataBytes.push(byte);
    }
    let padToggle = true;
    while (dataBytes.length < dataCodewordsCount) {
      dataBytes.push(padToggle ? 0xec : 0x11);
      padToggle = !padToggle;
    }

    // Split blocks & compute RS EC
    const blockSize = dataCodewordsCount / info.blocks;
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < info.blocks; b++) {
      const slice = Uint8Array.from(dataBytes.slice(b * blockSize, (b + 1) * blockSize));
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, info.ec));
    }

    const finalCodewords = [];
    for (let i = 0; i < blockSize; i++) {
      for (let b = 0; b < info.blocks; b++) finalCodewords.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < info.ec; i++) {
      for (let b = 0; b < info.blocks; b++) finalCodewords.push(ecBlocks[b][i]);
    }

    return { ver, codewords: finalCodewords };
  }

  function buildMatrix(ver, codewords) {
    const size = ver * 4 + 17;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));

    const setFunc = (x, y, dark) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      modules[y][x] = dark;
      isFunction[y][x] = true;
    };

    const drawFinder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFunc(cx + dx, cy + dy, dist !== 2 && dist !== 4);
        }
      }
    };

    drawFinder(3, 3);
    drawFinder(size - 4, 3);
    drawFinder(3, size - 4);

    // Timing patterns
    for (let i = 0; i < size; i++) {
      if (!isFunction[6][i]) setFunc(i, 6, i % 2 === 0);
      if (!isFunction[i][6]) setFunc(6, i, i % 2 === 0);
    }

    // Alignment patterns
    const align = ALIGNMENT_POS[ver];
    for (let i = 0; i < align.length; i++) {
      for (let j = 0; j < align.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) {
          continue;
        }
        const cx = align[i];
        const cy = align[j];
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            setFunc(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          }
        }
      }
    }

    // Reserve format info & dark module
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        if (!isFunction[8][i]) setFunc(i, 8, false);
        if (!isFunction[i][8]) setFunc(8, i, false);
      }
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunction[8][size - 1 - i]) setFunc(size - 1 - i, 8, false);
      if (!isFunction[size - 1 - i][8]) setFunc(8, size - 1 - i, false);
    }
    setFunc(8, size - 8, true);

    // Place data bits (zigzag from bottom-right)
    const allBits = [];
    for (const b of codewords) {
      for (let i = 7; i >= 0; i--) allBits.push((b >>> i) & 1);
    }
    let bitIdx = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!isFunction[y][x] && bitIdx < allBits.length) {
            modules[y][x] = allBits[bitIdx] === 1;
            bitIdx++;
          }
        }
      }
    }

    // Apply Mask 0: (x + y) % 2 === 0
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!isFunction[y][x] && (x + y) % 2 === 0) {
          modules[y][x] = !modules[y][x];
        }
      }
    }

    // Draw Format bits for ECC Level L (01) + Mask 0 (000) -> data = 01000
    let data = (0b01 << 3) | 0;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;

    const getBit = i => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFunc(8, i, getBit(i));
    setFunc(8, 7, getBit(6));
    setFunc(8, 8, getBit(7));
    setFunc(7, 8, getBit(8));
    for (let i = 9; i < 15; i++) setFunc(14 - i, 8, getBit(i));

    for (let i = 0; i < 8; i++) setFunc(size - 1 - i, 8, getBit(i));
    for (let i = 8; i < 15; i++) setFunc(8, size - 15 + i, getBit(i));
    setFunc(8, size - 8, true);

    return { size, modules };
  }

  function renderQrSvg(text, pixelSize = 180) {
    try {
      const { ver, codewords } = encodeData(text);
      const { size, modules } = buildMatrix(ver, codewords);
      const border = 3;
      const total = size + border * 2;
      let pathD = '';
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (modules[y][x]) {
            pathD += `M${x + border},${y + border}h1v1h-1z`;
          }
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges" class="qr-svg"><rect width="100%" height="100%" fill="#ffffff" rx="2"/><path d="${pathD}" fill="#0f172a"/></svg>`;
    } catch (e) {
      return `<div class="qr-fallback">URL: ${text}</div>`;
    }
  }

  global.renderQrSvg = renderQrSvg;
})(window);
