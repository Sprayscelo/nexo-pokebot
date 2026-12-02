// Gerador puro de QR Code (ISO 18004, modo Byte, correcao Nivel L, versoes 1..10).
// Sem dependencias externas: gera matriz booleana e SVG limpo para pareamento local/LAN.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

{
    let val = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = val;
        GF_LOG[val] = i;
        val <<= 1;
        if (val & 0x100) val ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
        GF_EXP[i] = GF_EXP[i - 255];
    }
}

function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = GF_EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
    }
    return poly;
}

function rsComputeRemainder(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
        const factor = data[i] ^ rem[0];
        for (let j = 0; j < ecCount - 1; j++) {
            rem[j] = rem[j + 1];
        }
        rem[ecCount - 1] = 0;
        if (factor !== 0) {
            for (let j = 0; j < ecCount; j++) {
                rem[j] ^= gfMul(gen[j + 1], factor);
            }
        }
    }
    return rem;
}

// Tabela ISO 18004 para Nivel L (Versoes 1..10): blocos [count, dataCW, ecCW] e centros de alinhamento.
const VERSION_SPECS = [
    null,
    { version: 1, totalDataCw: 19, blocks: [[1, 19, 7]], align: [] },
    { version: 2, totalDataCw: 34, blocks: [[1, 34, 10]], align: [6, 18] },
    { version: 3, totalDataCw: 55, blocks: [[1, 55, 15]], align: [6, 22] },
    { version: 4, totalDataCw: 80, blocks: [[1, 80, 20]], align: [6, 26] },
    { version: 5, totalDataCw: 108, blocks: [[1, 108, 26]], align: [6, 30] },
    { version: 6, totalDataCw: 136, blocks: [[2, 68, 18]], align: [6, 34] },
    { version: 7, totalDataCw: 156, blocks: [[2, 78, 20]], align: [6, 22, 38] },
    { version: 8, totalDataCw: 194, blocks: [[2, 97, 24]], align: [6, 24, 42] },
    { version: 9, totalDataCw: 232, blocks: [[2, 116, 30]], align: [6, 26, 46] },
    { version: 10, totalDataCw: 274, blocks: [[2, 68, 18], [2, 69, 18]], align: [6, 28, 50] },
];

function selectVersion(byteLength) {
    for (let v = 1; v <= 10; v++) {
        const spec = VERSION_SPECS[v];
        const countBits = v <= 9 ? 8 : 16;
        const capacityBits = spec.totalDataCw * 8;
        if (4 + countBits + byteLength * 8 <= capacityBits) {
            return spec;
        }
    }
    throw new Error(`Texto excede a capacidade maxima de 271 bytes do QR (recebido: ${byteLength} bytes).`);
}

function encodeDataCodewords(bytes, spec) {
    const bits = [];
    const pushBits = (value, len) => {
        for (let i = len - 1; i >= 0; i--) {
            bits.push((value >> i) & 1);
        }
    };

    // Modo Byte = 0100
    pushBits(0b0100, 4);
    pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) {
        pushBits(bytes[i], 8);
    }

    const capacityBits = spec.totalDataCw * 8;
    const terminatorLen = Math.min(4, capacityBits - bits.length);
    pushBits(0, terminatorLen);

    while (bits.length % 8 !== 0) {
        bits.push(0);
    }

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let b = 0; b < 8; b++) {
            byte = (byte << 1) | bits[i + b];
        }
        codewords.push(byte);
    }

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (codewords.length < spec.totalDataCw) {
        codewords.push(padBytes[padIdx % 2]);
        padIdx++;
    }

    return new Uint8Array(codewords);
}

function interleaveBlocks(dataCodewords, spec) {
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    let maxDataLen = 0;
    let maxEcLen = 0;

    for (const [count, dataLen, ecLen] of spec.blocks) {
        for (let i = 0; i < count; i++) {
            const slice = dataCodewords.subarray(offset, offset + dataLen);
            offset += dataLen;
            dataBlocks.push(slice);
            ecBlocks.push(rsComputeRemainder(slice, ecLen));
            if (dataLen > maxDataLen) maxDataLen = dataLen;
            if (ecLen > maxEcLen) maxEcLen = ecLen;
        }
    }

    const result = [];
    for (let i = 0; i < maxDataLen; i++) {
        for (const blk of dataBlocks) {
            if (i < blk.length) result.push(blk[i]);
        }
    }
    for (let i = 0; i < maxEcLen; i++) {
        for (const blk of ecBlocks) {
            if (i < blk.length) result.push(blk[i]);
        }
    }
    return new Uint8Array(result);
}

function computeFormatBits(mask) {
    // Nivel L = 01
    const data = (0b01 << 3) | (mask & 0b111);
    let d = data << 10;
    for (let i = 14; i >= 10; i--) {
        if ((d >> i) & 1) {
            d ^= 0x537 << (i - 10);
        }
    }
    return ((data << 10) | d) ^ 0x5412;
}

function computeVersionBits(version) {
    let d = version << 12;
    for (let i = 17; i >= 12; i--) {
        if ((d >> i) & 1) {
            d ^= 0x1f25 << (i - 12);
        }
    }
    return (version << 12) | d;
}

function buildBaseMatrix(spec) {
    const size = spec.version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));

    const setFunc = (r, c, dark) => {
        if (r < 0 || r >= size || c < 0 || c >= size) return;
        modules[r][c] = Boolean(dark);
        isFunc[r][c] = true;
    };

    const drawFinder = (topR, leftC) => {
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const r = topR + dr;
                const c = leftC + dc;
                if (r < 0 || r >= size || c < 0 || c >= size) continue;
                const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                setFunc(r, c, inOuter && (onBorder || inCenter));
            }
        }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i <= size - 9; i++) {
        const dark = i % 2 === 0;
        setFunc(6, i, dark);
        setFunc(i, 6, dark);
    }

    // Alignment patterns (versao >= 2)
    const align = spec.align;
    for (const rCenter of align) {
        for (const cCenter of align) {
            const overlapsFinder =
                (rCenter <= 8 && cCenter <= 8) ||
                (rCenter <= 8 && cCenter >= size - 9) ||
                (rCenter >= size - 9 && cCenter <= 8);
            if (overlapsFinder) continue;
            for (let dr = -2; dr <= 2; dr++) {
                for (let dc = -2; dc <= 2; dc++) {
                    const dist = Math.max(Math.abs(dr), Math.abs(dc));
                    setFunc(rCenter + dr, cCenter + dc, dist !== 1);
                }
            }
        }
    }

    // Modulo escuro obrigatorio em (4*V + 9, 8)
    setFunc(4 * spec.version + 9, 8, true);

    // Reserva area de format info para marcar como funcao antes de preencher dados
    for (let i = 0; i <= 5; i++) {
        setFunc(i, 8, false);
        setFunc(8, i, false);
    }
    setFunc(7, 8, false);
    setFunc(8, 8, false);
    setFunc(8, 7, false);
    for (let i = 0; i < 7; i++) {
        setFunc(size - 1 - i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
        setFunc(8, size - 8 + i, false);
    }

    // Informacao de versao para V >= 7
    if (spec.version >= 7) {
        const vBits = computeVersionBits(spec.version);
        for (let k = 0; k < 18; k++) {
            const bit = Boolean((vBits >> k) & 1);
            const a = size - 11 + (k % 3);
            const b = Math.floor(k / 3);
            setFunc(b, a, bit);
            setFunc(a, b, bit);
        }
    }

    return { size, modules, isFunc };
}

function drawFormatInfo(modules, size, mask) {
    const bits = computeFormatBits(mask);
    for (let i = 0; i <= 5; i++) {
        modules[i][8] = Boolean((bits >> i) & 1);
    }
    modules[7][8] = Boolean((bits >> 6) & 1);
    modules[8][8] = Boolean((bits >> 7) & 1);
    modules[8][7] = Boolean((bits >> 8) & 1);
    for (let i = 9; i < 15; i++) {
        modules[8][14 - i] = Boolean((bits >> i) & 1);
    }

    for (let i = 0; i <= 7; i++) {
        modules[8][size - 1 - i] = Boolean((bits >> i) & 1);
    }
    for (let i = 8; i < 15; i++) {
        modules[size - 15 + i][8] = Boolean((bits >> i) & 1);
    }
}

function placeCodewords(modules, isFunc, size, codewords) {
    const totalBits = codewords.length * 8;
    let bitIndex = 0;
    let upward = true;

    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step++) {
            const r = upward ? size - 1 - step : step;
            for (let dx = 0; dx < 2; dx++) {
                const c = right - dx;
                if (isFunc[r][c]) continue;
                let dark = false;
                if (bitIndex < totalBits) {
                    const cw = codewords[bitIndex >> 3];
                    dark = Boolean((cw >> (7 - (bitIndex & 7))) & 1);
                    bitIndex++;
                }
                modules[r][c] = dark;
            }
        }
        upward = !upward;
    }
}

function maskBit(mask, r, c) {
    switch (mask) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        default: return false;
    }
}

function applyMask(baseModules, isFunc, size, mask) {
    const out = Array.from({ length: size }, (_, r) => {
        const row = new Array(size);
        for (let c = 0; c < size; c++) {
            const val = baseModules[r][c];
            row[c] = !isFunc[r][c] && maskBit(mask, r, c) ? !val : val;
        }
        return row;
    });
    drawFormatInfo(out, size, mask);
    return out;
}

function countFinderPatternPenalties(line) {
    let score = 0;
    const len = line.length;
    for (let i = 0; i <= len - 11; i++) {
        // 00001011101
        if (
            !line[i] && !line[i + 1] && !line[i + 2] && !line[i + 3] &&
            line[i + 4] && !line[i + 5] && line[i + 6] && line[i + 7] && line[i + 8] && !line[i + 9] && line[i + 10]
        ) {
            score += 40;
        }
        // 10111010000
        if (
            line[i] && !line[i + 1] && line[i + 2] && line[i + 3] && line[i + 4] && !line[i + 5] && line[i + 6] &&
            !line[i + 7] && !line[i + 8] && !line[i + 9] && !line[i + 10]
        ) {
            score += 40;
        }
    }
    return score;
}

function scorePenalty(modules, size) {
    let penalty = 0;

    // N1 e N3 por linhas e colunas
    const colBuf = new Array(size);
    let darkCount = 0;

    for (let r = 0; r < size; r++) {
        const row = modules[r];
        let runColor = row[0];
        let runLen = 1;
        if (row[0]) darkCount++;
        for (let c = 1; c < size; c++) {
            if (row[c]) darkCount++;
            if (row[c] === runColor) {
                runLen++;
            } else {
                if (runLen >= 5) penalty += 3 + (runLen - 5);
                runColor = row[c];
                runLen = 1;
            }
        }
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        penalty += countFinderPatternPenalties(row);
    }

    for (let c = 0; c < size; c++) {
        let runColor = modules[0][c];
        let runLen = 1;
        colBuf[0] = runColor;
        for (let r = 1; r < size; r++) {
            const val = modules[r][c];
            colBuf[r] = val;
            if (val === runColor) {
                runLen++;
            } else {
                if (runLen >= 5) penalty += 3 + (runLen - 5);
                runColor = val;
                runLen = 1;
            }
        }
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        penalty += countFinderPatternPenalties(colBuf);
    }

    // N2: blocos 2x2 da mesma cor
    for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
            const v = modules[r][c];
            if (modules[r][c + 1] === v && modules[r + 1][c] === v && modules[r + 1][c + 1] === v) {
                penalty += 3;
            }
        }
    }

    // N4: proporcao de modulos escuros em relacao a 50%
    const total = size * size;
    const pct = (darkCount * 100) / total;
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;

    return penalty;
}

/**
 * Gera a matriz booleana 2D de um QR Code (modo Byte, ECC Nivel L, versoes 1..10).
 * @param {string} text Texto UTF-8 a codificar (ate 271 bytes).
 * @returns {boolean[][]} Matriz quadrada onde true representa modulo escuro.
 */
export function generateQrMatrix(text) {
    const str = String(text ?? '');
    if (!str) {
        throw new Error('Texto vazio nao pode ser codificado em QR Code.');
    }
    const bytes = new TextEncoder().encode(str);
    const spec = selectVersion(bytes.length);
    const dataCw = encodeDataCodewords(bytes, spec);
    const finalCw = interleaveBlocks(dataCw, spec);

    const { size, modules, isFunc } = buildBaseMatrix(spec);
    placeCodewords(modules, isFunc, size, finalCw);

    let bestMatrix = null;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
        const candidate = applyMask(modules, isFunc, size, mask);
        const penalty = scorePenalty(candidate, size);
        if (penalty < bestScore) {
            bestScore = penalty;
            bestMatrix = candidate;
        }
    }
    return bestMatrix;
}

function escapeAttr(val) {
    return String(val ?? '').replace(/[&"'<>]/g, '');
}

/**
 * Renderiza um QR Code como string SVG limpa e sem dependencias.
 * @param {string} text Texto a codificar no QR Code.
 * @param {object} [options] Configuracoes visuais (size, margin, fg, bg).
 * @returns {string} Documento SVG pronto para HTML/DOM.
 */
export function renderQrSvg(text, { size = 200, margin = 2, fg = '#0b0c0c', bg = '#ffffff' } = {}) {
    const matrix = generateQrMatrix(text);
    const n = matrix.length;
    const safeMargin = Math.max(0, Math.floor(Number(margin) || 0));
    const safeSize = Math.max(32, Math.floor(Number(size) || 200));
    const viewDim = n + safeMargin * 2;

    const parts = [];
    for (let r = 0; r < n; r++) {
        const row = matrix[r];
        let c = 0;
        while (c < n) {
            if (!row[c]) {
                c++;
                continue;
            }
            let end = c + 1;
            while (end < n && row[end]) end++;
            const run = end - c;
            parts.push(`M${c + safeMargin},${r + safeMargin}h${run}v1h-${run}z`);
            c = end;
        }
    }

    const bgColor = escapeAttr(bg) || '#ffffff';
    const fgColor = escapeAttr(fg) || '#0b0c0c';
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${safeSize}" height="${safeSize}" ` +
        `viewBox="0 0 ${viewDim} ${viewDim}" shape-rendering="crispEdges" role="img" aria-label="QR Code">` +
        `<rect width="100%" height="100%" fill="${bgColor}"/>` +
        `<path d="${parts.join('')}" fill="${fgColor}"/>` +
        `</svg>`
    );
}
