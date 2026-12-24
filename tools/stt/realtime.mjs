// Transcribe a finished clip through Sarvam's realtime socket, the same way the app streams a reading.
import { execFileSync } from 'node:child_process';
import { apiKey, log } from '../lib/sarvam.mjs';

export const RT_LANG = { hi: 'hi-IN', od: 'or-IN' }; // Odia is or-IN on the realtime API only

export function pcm16k(file) {
  return execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 });
}

export function transcribe(pcm, lang, keyterms = [], speed = 1) {
  return new Promise((resolve, reject) => {
    const q = new URLSearchParams({ language_code: RT_LANG[lang], model: 'saaras:v4', mode: 'transcribe', encoding: 'linear16', sample_rate: '16000', stream_type: 'fast', endpointing: 'manual' });
    if (keyterms.length) q.set('keyterms', JSON.stringify(keyterms.slice(0, 50)));
    const ws = new WebSocket(`wss://api.sarvam.ai/speech-to-text-realtime/ws?${q}`, [`api-subscription-key.${apiKey()}`]);
    const finals = [], partials = [];
    let last = '', error = '';
    const timer = setTimeout(() => ws.close(), 60000);
    ws.onmessage = async (e) => {
      const m = JSON.parse(e.data);
      if (m.event === 'transcript.partial') { last = m.text; partials.push(m.text); }
      if (m.event === 'transcript.final') finals.push(m.text);
      if (m.event === 'error') error = m.message || m.code;
      if (m.event === 'transcript.final' && sent) ws.send(JSON.stringify({ event: 'end' }));
      if (m.event === 'session.end') ws.close();
      if (m.event !== 'session.begin') return;
      ws.send(JSON.stringify({ event: 'speech_start' }));
      for (let i = 0; i < pcm.length; i += 3200) {
        ws.send(JSON.stringify({ event: 'audio_input', audio: pcm.subarray(i, i + 3200).toString('base64') }));
        await new Promise((r) => setTimeout(r, 100 / speed));
      }
      sent = true;
      ws.send(JSON.stringify({ event: 'speech_end' }));
      setTimeout(() => ws.close(), 3000); // silence produces no final transcript
    };
    let sent = false;
    ws.onclose = () => {
      clearTimeout(timer);
      log('stt-realtime', ((pcm.length / 32000) * 0.49) / 60);
      if (error && !finals.length) return reject(new Error(error));
      resolve({ text: finals.join(' ') || last, partials });
    };
    ws.onerror = () => {};
  });
}
