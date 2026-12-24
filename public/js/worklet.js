// Microphone -> 16 kHz 16-bit mono, delivered in 100 ms chunks with their loudness.
class Pcm16 extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.pos = 0; // read position, in input samples, relative to the start of the current block
    this.sum = 0;
    this.n = 0;
    this.out = new Int16Array(1600);
    this.len = 0;
    this.energy = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      // average the samples that fall into one output sample (a cheap low-pass)
      this.sum += input[i];
      this.n++;
      if (i + 1 < this.pos + this.step) continue;
      this.pos += this.step;
      const s = Math.max(-1, Math.min(1, this.sum / this.n));
      this.sum = 0;
      this.n = 0;
      this.energy += s * s;
      this.out[this.len++] = s * 32767;
      if (this.len === 1600) {
        this.port.postMessage({ pcm: this.out.buffer, rms: Math.sqrt(this.energy / 1600) }, [this.out.buffer]);
        this.out = new Int16Array(1600);
        this.len = 0;
        this.energy = 0;
      }
    }
    this.pos -= input.length;
    return true;
  }
}
registerProcessor('pcm16', Pcm16);
