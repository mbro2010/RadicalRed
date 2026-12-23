/* The Play screen's sound: an AudioWorklet that plays the game's samples as they arrive from the game thread (over a
 * MessagePort, so the page's own thread never handles them). The game makes sound at its own rate, 32768 or 65536
 * samples a second and changing as it runs, so each chunk carries its rate and is resampled to the device's. Playback
 * runs a fraction of a percent faster or slower to keep about 80 ms queued: enough to ride out a late frame, too little
 * to hear as lag. If the queue runs dry the sound fades out and waits to fill up again rather than crackling. */
class GBASound extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];        // chunks: { s: Float32Array (interleaved stereo), n: frames, i: next frame, rate }
    this.queued = 0;        // seconds of sound waiting
    this.target = 0.08;
    this.primed = false;
    this.a0 = 0; this.a1 = 0; this.b0 = 0; this.b1 = 0;   // the two input frames the output falls between
    this.frac = 1;
    this.rate = 32768;
    this.volume = 1;
    this.tail = 0; this.tail1 = 0;                        // the last output, faded out after running dry
    this.port.onmessage = e => {
      const d = e.data || {};
      if (d.port) {   // (v135) a new game thread's port takes over from the last one's, whose leftover sound is dropped
        if (this.src) this.src.onmessage = null;
        this.src = d.port; this.queue = []; this.queued = 0; this.primed = false;
        d.port.onmessage = ev => this.push(ev.data);
      }
      if (typeof d.volume === 'number') this.volume = Math.max(0, Math.min(1, d.volume));
      if (d.reset) { this.queue = []; this.queued = 0; this.primed = false; }
    };
  }

  push(d) {
    if (!d || !d.samples || !d.rate) return;
    const src = d.samples, n = src.length >> 1;
    if (!n) return;
    const s = new Float32Array(2 * n);
    for (let i = 0; i < 2 * n; i++) s[i] = src[i] / 32768;
    this.queue.push({ s, n, i: 0, rate: d.rate });
    this.queued += n / d.rate;
    // far too much waiting (frames bunched up while the page was busy): drop the oldest so sound stays with the picture
    while (this.queued > 0.25 && this.queue.length > 1) { const c = this.queue.shift(); this.queued -= (c.n - c.i) / c.rate; }
  }

  /** Steps to the next input frame; false when there is none. */
  next() {
    while (this.queue.length) {
      const c = this.queue[0];
      if (c.i < c.n) {
        this.a0 = this.b0; this.a1 = this.b1;
        this.b0 = c.s[2 * c.i]; this.b1 = c.s[2 * c.i + 1];
        c.i++;
        this.queued -= 1 / c.rate;
        this.rate = c.rate;
        return true;
      }
      this.queue.shift();
    }
    this.queued = 0;
    return false;
  }

  process(inputs, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0], len = L.length;
    let k = 0;
    if (!this.primed && this.queued >= this.target) this.primed = true;
    if (this.primed) {
      // faster when more than the target is waiting, slower when less: at most half a percent, which nobody hears
      const adjust = 1 + Math.max(-0.005, Math.min(0.005, 0.005 * (this.queued - this.target) / this.target));
      for (; k < len; k++) {
        let dry = false;
        while (this.frac >= 1) { if (!this.next()) { dry = true; break; } this.frac -= 1; }
        if (dry) { this.primed = false; this.frac = 1; break; }
        const l = (this.a0 + (this.b0 - this.a0) * this.frac) * this.volume;
        const r = (this.a1 + (this.b1 - this.a1) * this.frac) * this.volume;
        L[k] = l; R[k] = r; this.tail = l; this.tail1 = r;
        this.frac += this.rate / sampleRate * adjust;
      }
    }
    // silence, faded from the last sample so a gap doesn't click
    for (; k < len; k++) { this.tail *= 0.995; this.tail1 *= 0.995; L[k] = this.tail; R[k] = this.tail1; }
    return true;
  }
}
registerProcessor('gba-sound', GBASound);
