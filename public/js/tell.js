// "Say it, then read it", written down while it is still being said: the microphone is streamed to
// the Worker, which relays it to Dictate's live socket (worker/own.js).
import { capture } from './mic.js';

const FINISH_MS = 8000; // after Done; past this the caller sends its own recording instead

/**
 * handlers: onText(written so far), onLevel(rms), onError(code)
 * Returns { done(): Promise<scene>, cancel() }. done() rejects with .code when it can't.
 */
export function liveTell(stream, lang, { onText, onLevel, onError }) {
  const chunks = [];
  let sent = 0, ready = false, ending = false, settle;
  const result = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  result.catch(() => {}); // a failure before Done is reported through onError
  const fail = (code) => settle.reject(Object.assign(new Error(code), { code }));

  const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/own/live?lang=${lang}`);
  const flush = () => {
    while (ready && socket.readyState === 1 && sent < chunks.length) socket.send(chunks[sent++]);
    if (ready && ending && socket.readyState === 1) socket.send(JSON.stringify({ type: 'end' }));
  };
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'ready') { ready = true; flush(); }
    if (m.type === 'text') onText(m.text);
    if (m.type === 'done') settle.resolve(m.scene);
    if (m.type === 'error') { fail(m.code); onError(m.code); }
  };
  socket.onclose = () => fail('unavailable');

  const capturing = capture(stream, ({ pcm, rms }) => {
    if (ending) return;
    chunks.push(pcm);
    flush();
    onLevel(rms);
  });
  capturing.catch(() => fail('unavailable'));

  const hangUp = () => {
    capturing.then((stop) => stop(), () => {});
    if (socket.readyState === 0) socket.onopen = () => socket.close();
    else socket.close();
  };

  return {
    async done() {
      ending = true;
      flush();
      const late = setTimeout(() => fail('slow'), FINISH_MS);
      try { return await result; } finally { clearTimeout(late); hangUp(); }
    },
    cancel: hangUp,
  };
}
