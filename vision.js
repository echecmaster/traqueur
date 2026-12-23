// Les « yeux » : charge le moteur et les deux réseaux, et répond à deux questions. Où est la pièce ? Quelle face montre-t-elle ?
import { MODEL } from './model.js';

const bytes = s => typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), c => c.charCodeAt(0));
function half(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.length), o = new Float32Array(u8.length / 2);
  for (let i = 0; i < o.length; i++) { const h = v.getUint16(i * 2, true), e = h >> 10 & 31, f = h & 1023; o[i] = (h & 32768 ? -1 : 1) * (e ? (1 + f / 1024) * 2 ** (e - 15) : f * 2 ** -24); }
  return o;
}
const sig = x => 1 / (1 + Math.exp(-x));

export async function loadEyes() {
  const memory = new WebAssembly.Memory({ initial: 640 }), { instance } = await WebAssembly.instantiate(bytes(MODEL.wasm), { env: { memory } }), { heap, crop, conv, relief } = instance.exports;
  let top = heap(); const take = n => { const p = top; top = top + n + 255 & ~255; const need = top - memory.buffer.byteLength; if (need > 0) memory.grow(Math.ceil(need / 65536)); return p; };
  const nets = {};
  for (const k of ['find', 'read']) {
    const w = half(bytes(MODEL[k].weights)), base = take(w.length * 4); new Float32Array(memory.buffer).set(w, base / 4); let p = base;
    nets[k] = MODEL[k].layers.map(([ci, co, n, st, dil, pad, relu]) => { const wt = p, b = p + ci * co * n * n * 4; p = b + co * 4; return { ci, co, n, st, dil, pad, relu, wt, b }; });
  }
  const A = take(1 << 21), B = take(1 << 21); let W = 0, H = 0, cap = 0, cur = 0, old = 0, seen = 0;
  const run = (net, w, h) => {
    let a = A, b = B;
    for (const l of net) { conv(a, h, w, l.ci, b, l.co, l.n, l.st, l.dil, l.pad, l.wt, l.b, l.relu); const f = v => Math.floor((v + 2 * l.pad - l.dil * (l.n - 1) - 1) / l.st) + 1; h = f(h); w = f(w); [a, b] = [b, a]; }
    return { o: new Float32Array(memory.buffer, a, w * h * net.at(-1).co), w, h, c: net.at(-1).co };
  };

  return {
    /** Donne une nouvelle image RGBA. */
    frame(data, w, h) {
      if (w !== W || h !== H) { if (w * h * 4 > cap) { cap = w * h * 4; cur = take(cap); old = take(cap); } W = w; H = h; seen = 0; }
      [cur, old] = [old, cur]; new Uint8Array(memory.buffer).set(data, cur); seen++;
      if (seen === 1) new Uint8Array(memory.buffer).copyWithin(old, cur, cur + w * h * 4);
    },
    get size() { return [W, H]; },
    /** Cherche des pièces dans un rectangle réduit à `px` pixels de grand côté. Renvoie [{x, y, d, s}] en pixels de l'image, les meilleures d'abord. */
    find(x0, y0, w, h, px, max = 4) {
      const s = Math.max(w, h) / px, gw = Math.max(32, Math.round(w / s / 8) * 8), gh = Math.max(32, Math.round(h / s / 8) * 8), sx = w / gw, sy = h / gh;
      crop(cur, old, W, H, x0, y0, sx, sy, A, gw, gh, 4); const { o, w: ow, h: oh, c } = run(nets.find, gw, gh), hits = [];
      for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
        const v = o[(y * ow + x) * c]; if (v < -3) continue; let peak = true, sw = 0, px = 0, py = 0;
        for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= ow || Y >= oh) continue; const u = o[(Y * ow + X) * c]; if (u > v) peak = false; const g = sig(u) ** 2; sw += g; px += g * X; py += g * Y; }
        if (peak) hits.push({ x: x0 + (px / sw * 8 + 4) * sx, y: y0 + (py / sw * 8 + 4) * sy, d: 24 * Math.exp(o[(y * ow + x) * c + 1]) * s, s: v });
      }
      return hits.sort((a, b) => b.s - a.s).slice(0, max);
    },
    /** Lit la pièce centrée en (x, y), de diamètre d. coin, face, two : logits (face > 0 = pile) ; tilt : 1 de face, 0 par la tranche ; lum : clarté du centre. */
    read(x, y, d) {
      const k = d * 1.39 / 64; crop(cur, old, W, H, x - 32 * k, y - 32 * k, k, k, A, 64, 64, 3); relief(A, 64); const f = new Float32Array(memory.buffer, A, 16384); let lum = 0;
      for (let j = 24; j < 40; j++) for (let i = 24; i < 40; i++) { const q = (j * 64 + i) * 4; lum += f[q] + f[q + 1] + f[q + 2]; }
      const { o } = run(nets.read, 64, 64); return { coin: o[0], face: o[1], tilt: sig(o[2]), two: o[3], lum: lum / 768 };
    },
  };
}
