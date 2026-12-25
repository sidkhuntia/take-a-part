// One turn at the microphone: record locally, and stream to the listening relay for live words.
// The recording never depends on the network: if the relay fails, the take is still kept.

let ctx, loaded;

/** Call from a tap so the browser lets audio run. */
export function unlockAudio() {
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

async function getStream() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
  return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}

/** Ask for permission once, up front. Returns false if the microphone can't be used. */
export async function askForMic() {
  try {
    (await getStream()).getTracks().forEach((t) => t.stop());
    return true;
  } catch {
    return false;
  }
}

/**
 * handlers: onText(text), onLevel(rms), onLive(isLive, reason)
 * Returns { finish(): Promise<{chunks, text, answered}>, cancel(): chunks }. answered: the relay had the last word.
 */
export async function openTurn(lang, handlers) {
  unlockAudio();
  const stream = await getStream();
  loaded ||= ctx.audioWorklet.addModule('/js/worklet.js');
  await loaded;
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'pcm16');
  const chunks = [];
  let ws = null, ready = false, sent = 0, partial = '', finalText = null, onFinal = null, closed = false, ending = false;

  const lost = (reason) => {
    if (closed) return;
    ready = false;
    ws = null;
    onFinal?.();
    if (!ending) handlers.onLive(false, reason);
  };
  const flush = () => { while (ready && ws.readyState === 1 && sent < chunks.length) ws.send(chunks[sent++]); };

  if (navigator.onLine === false) lost('offline');
  else {
    // No word hints: with them, speech-to-text "hears" the expected words in silence and noise.
    ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/listen?lang=${lang}`);
    const socket = ws;
    let refused = '';
    const patience = setTimeout(() => { if (!ready) socket.close(); }, 6000);
    socket.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'ready') { clearTimeout(patience); ready = true; flush(); handlers.onLive(true); }
      if (m.type === 'partial') { partial = m.text; handlers.onText(m.text); }
      if (m.type === 'final') { finalText = m.text; handlers.onText(m.text); onFinal?.(); }
      if (m.type === 'error') refused = m.code;
    };
    socket.onclose = () => { clearTimeout(patience); if (ws === socket) lost(refused || (navigator.onLine ? 'unavailable' : 'offline')); };
  }

  node.port.onmessage = ({ data }) => {
    if (closed) return;
    chunks.push(data.pcm);
    flush();
    handlers.onLevel(data.rms);
  };
  source.connect(node);
  node.connect(ctx.destination); // the worklet writes silence; connecting keeps it running

  // closing a socket that is still connecting can leave the relay unaware, holding its slot
  const hangUp = () => {
    const socket = ws;
    if (socket?.readyState === 0) socket.onopen = () => socket.close();
    else socket?.close();
  };

  const release = () => {
    node.port.onmessage = null;
    source.disconnect();
    node.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  };

  return {
    async finish() {
      if (closed) return { chunks, text: finalText || partial, answered: finalText !== null };
      release();
      ending = true;
      if (ws && ready) {
        flush();
        await new Promise((resolve) => {
          onFinal = resolve;
          if (finalText !== null) resolve();
          ws.send(JSON.stringify({ type: 'end' }));
          setTimeout(resolve, 2500);
        });
      }
      closed = true;
      hangUp();
      return { chunks, text: finalText || partial, answered: finalText !== null };
    },
    cancel() {
      if (closed) return chunks;
      closed = true;
      release();
      hangUp();
      return chunks;
    },
  };
}
