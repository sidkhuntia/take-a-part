// Turn a reading into a clip for the radio play, and join the whole play into one file.

export function wav(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i], true);
  return new Blob([view], { type: 'audio/wav' });
}

/** A slow reader's long gaps are fine while reading, but the play shouldn't sit in them: keep 0.8 s of each. */
function closeGaps(samples, quiet, size) {
  const parts = [];
  let from = 0;
  for (let i = 0; i < quiet.length;) {
    let j = i;
    while (j < quiet.length && quiet[j]) j++;
    if (j - i > 60) { // over 1.2 s: cut the middle, leaving 0.4 s at each side
      parts.push(samples.subarray(from, (i + 20) * size));
      from = (j - 20) * size;
    }
    i = j + 1;
  }
  parts.push(samples.subarray(from));
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
}

/** Trim the silence around a reading, shorten long pauses and match the cast's level. Returns null if nothing was said. */
export function take(chunks) {
  const all = new Int16Array(chunks.reduce((n, c) => n + c.byteLength / 2, 0));
  let at = 0;
  for (const c of chunks) { const a = new Int16Array(c); all.set(a, at); at += a.length; }
  const size = 320; // 20 ms
  const loud = [];
  for (let i = 0; i + size <= all.length; i += size) {
    let e = 0;
    for (let k = i; k < i + size; k++) e += (all[k] / 32768) ** 2;
    loud.push(Math.sqrt(e / size));
  }
  if (!loud.length) return null;
  const sorted = [...loud].sort((a, b) => a - b);
  const gate = Math.max(0.008, sorted[Math.floor(sorted.length * 0.15)] * 3);
  const first = loud.findIndex((v) => v > gate);
  if (first < 0) return null;
  let last = loud.length - 1;
  while (loud[last] <= gate) last--;
  const from = Math.max(0, first - 10), to = last + 14;
  const cut = closeGaps(all.slice(from * size, Math.min(all.length, to * size)), loud.slice(from, to).map((v) => v <= gate), size);
  const voiced = loud.filter((v) => v > gate);
  const rms = Math.sqrt(voiced.reduce((s, v) => s + v * v, 0) / voiced.length);
  let peak = 1;
  for (const v of cut) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(0.12 / rms, (0.9 * 32767) / peak, 12);
  for (let i = 0; i < cut.length; i++) cut[i] *= gain;
  return { url: URL.createObjectURL(wav(cut, 16000)), dur: cut.length / 16000 };
}

/** Join clips (by URL) into one WAV with a short breath between lines. */
export async function joinClips(urls) {
  const rate = 24000;
  const ctx = new OfflineAudioContext(1, 1, rate);
  const buffers = [];
  for (const url of urls) buffers.push(await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer()));
  const gap = Math.round(rate * 0.3);
  const out = new Int16Array(buffers.reduce((n, b) => n + b.length + gap, 0));
  let at = 0;
  for (const b of buffers) {
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) out[at + i] = Math.max(-1, Math.min(1, d[i])) * 32767;
    at += b.length + gap;
  }
  return wav(out, rate);
}
