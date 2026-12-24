// Stream an audio file to Sarvam realtime STT at real speed and print what comes back, with timing.
// usage: node tools/stt/rt-probe.mjs <audio> <hi-IN|or-IN> [keyterms comma separated]
import { execFileSync } from 'node:child_process';
import { apiKey, log } from '../lib/sarvam.mjs';

const [file, language, terms = ''] = process.argv.slice(2);
const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 });
const q = new URLSearchParams({ language_code: language, model: 'saaras:v4', mode: 'transcribe', encoding: 'linear16', sample_rate: '16000', stream_type: 'fast', endpointing: 'manual' });
if (terms) q.set('keyterms', JSON.stringify(terms.split(',')));
const ws = new WebSocket(`wss://api.sarvam.ai/speech-to-text-realtime/ws?${q}`, [`api-subscription-key.${apiKey()}`]);
const t0 = Date.now(); let ended = 0;
const at = () => ((Date.now() - t0) / 1000).toFixed(2);
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.event === 'session.begin') return start();
  console.log(at(), m.event, m.text ?? m.message ?? '', ended ? `(+${Date.now() - ended}ms after end)` : '');
  if (m.event === 'transcript.final') ws.send(JSON.stringify({ event: 'end' }));
  if (m.event === 'session.end' || m.event === 'error') ws.close();
};
ws.onerror = (e) => console.log('error', e.message);
ws.onclose = (e) => { console.log('closed', e.code, e.reason); process.exit(0); };
async function start() {
  ws.send(JSON.stringify({ event: 'speech_start' }));
  for (let i = 0; i < pcm.length; i += 3200) {
    ws.send(JSON.stringify({ event: 'audio_input', audio: pcm.subarray(i, i + 3200).toString('base64') }));
    await new Promise((r) => setTimeout(r, 100));
  }
  ended = Date.now();
  ws.send(JSON.stringify({ event: 'speech_end' }));
}
setTimeout(() => process.exit(1), 40000);
log('rt-probe', (pcm.length / 32000) * 0.49 / 60);
