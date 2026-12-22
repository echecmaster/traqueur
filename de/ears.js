// Écoute du micro : repère les chocs brefs du dé et leur force relative.
export class Ears {
  constructor(ctx, stream) {
    this.ctx = ctx; this.node = ctx.createAnalyser(); this.node.fftSize = 8192;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500; // les chocs claquent, la voix gronde
    ctx.createMediaStreamSource(stream).connect(hp); hp.connect(this.node);
    this.buf = new Float32Array(8192); this.last = ctx.currentTime; this.floor = 0.003; this.peak = 0.03; this.prev = 0; this.quietUntil = 0;
    this.level = 0; this.wave = [];
  }
  /** Renvoie les chocs entendus depuis le dernier appel : [{ago, force}]. */
  poll() {
    const now = this.ctx.currentTime, block = Math.round(this.ctx.sampleRate * 0.005);
    const n = Math.min(Math.floor((now - this.last) * this.ctx.sampleRate / block), Math.floor(this.buf.length / block));
    if (n < 1) return [];
    this.node.getFloatTimeDomainData(this.buf);
    const out = [];
    for (let k = n; k > 0; k--) {
      const from = this.buf.length - k * block; let e = 0;
      for (let i = from; i < from + block; i++) e += this.buf[i] ** 2;
      e = Math.sqrt(e / block);
      const t = now - k * 0.005;
      if (e > this.floor * 4 && e > this.prev * 1.5 && t > this.quietUntil) {
        this.peak = Math.max(this.peak * 0.98, e);
        out.push({ ago: k * 0.005, force: Math.max(0.15, Math.min(1, e / this.peak)) }); this.quietUntil = t + 0.03;
      }
      if (e < this.floor) this.floor = Math.max(0.0008, this.floor * 0.97 + e * 0.03); else this.floor += (Math.min(e, this.floor * 3) - this.floor) * 0.004;
      this.prev = e; this.level = e; this.wave.push(Math.min(1, e / this.peak));
    }
    if (this.wave.length > 400) this.wave.splice(0, this.wave.length - 400);
    this.last = now; return out;
  }
}
