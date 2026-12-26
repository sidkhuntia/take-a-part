// One turn at the microphone: record locally, and stream to the listening relay for live words.
// The recording never depends on the network: if the relay fails, the take is still kept.
// The connection and the microphone can be got ready before the turn (dialAhead, micAhead);
// nothing is recorded or sent until the turn itself.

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
const stopTracks = (stream) => stream.getTracks().forEach((t) => t.stop());

function worklet() {
  loaded ||= ctx.audioWorklet.addModule('/js/worklet.js').catch((e) => { loaded = null; throw e; });
  return loaded;
}

/** Ask for permission once, up front. Returns false if the microphone can't be used. */
export async function askForMic() {
  try {
    stopTracks(await getStream());
    worklet().catch(() => {}); // loaded now, so the first turn doesn't wait for it
    return true;
  } catch {
    return false;
  }
}

/** Hand a stream's sound on in 100 ms chunks. Returns a function that stops handing it on. */
export async function capture(stream, onChunk) {
  unlockAudio();
  await worklet();
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'pcm16');
  node.port.onmessage = ({ data }) => onChunk(data);
  source.connect(node);
  node.connect(ctx.destination); // the worklet writes silence; connecting keeps it running
  return () => {
    node.port.onmessage = null;
    source.disconnect();
    node.disconnect();
  };
}

/* ---------- the connection to the relay ---------- */

const STALE_MS = 12000; // the relay drops a connection that has had no audio for 15 s

function dial(lang) {
  const link = { lang, at: performance.now(), ready: false, dead: '', onMessage: null, onDead: null };
  if (navigator.onLine === false) { link.dead = 'offline'; return link; }
  // No word hints: with them, speech-to-text "hears" the expected words in silence and noise.
  const socket = (link.socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/listen?lang=${lang}`));
  const patience = setTimeout(() => { if (!link.ready) socket.close(); }, 6000);
  let refused = '';
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'ready') { clearTimeout(patience); link.ready = true; }
    if (m.type === 'error') refused = m.code;
    link.onMessage?.(m);
  };
  socket.onclose = () => {
    clearTimeout(patience);
    link.dead = refused || (navigator.onLine ? 'unavailable' : 'offline');
    link.onDead?.(link.dead);
  };
  return link;
}

// closing a socket that is still connecting can leave the relay unaware, holding its slot
function hangUp(link) {
  const socket = link?.socket;
  if (socket?.readyState === 0) socket.onopen = () => socket.close();
  else socket?.close();
}

const usable = (link, lang) => link && link.lang === lang && !link.dead && performance.now() - link.at < STALE_MS;

let nextLink = null, nextStream = null, forgotten;

export function dialAhead(lang) {
  if (usable(nextLink, lang)) return;
  hangUp(nextLink);
  nextLink = dial(lang);
}
export function micAhead() {
  if (nextStream) return;
  nextStream = getStream();
  nextStream.catch(() => {});
  clearTimeout(forgotten);
  forgotten = setTimeout(dropMic, 8000); // never leave a microphone open that no turn came for
}
function dropMic() {
  clearTimeout(forgotten);
  nextStream?.then(stopTracks, () => {});
  nextStream = null;
}
/** The turn that was expected isn't coming. */
export function dropAhead() {
  hangUp(nextLink);
  nextLink = null;
  dropMic();
}

/* ---------- a turn ---------- */

/**
 * handlers: onText(text), onLevel(rms), onLive(isLive, reason)
 * Returns { finish(): Promise<{chunks, text, answered}>, cancel(): chunks }. answered: the relay had the last word.
 */
export async function openTurn(lang, handlers) {
  unlockAudio();
  // taken before the first await, so dropAhead() can't close what this turn is about to use
  const early = nextStream;
  let link = usable(nextLink, lang) ? nextLink : null;
  if (!link) hangUp(nextLink);
  nextLink = nextStream = null;
  clearTimeout(forgotten);
  link ||= dial(lang);

  let stream, stopCapture;
  const chunks = [];
  let sent = 0, partial = '', finalText = null, onFinal = null, closed = false, ending = false;

  const flush = () => { while (link.ready && !link.dead && link.socket.readyState === 1 && sent < chunks.length) link.socket.send(chunks[sent++]); };
  const lost = (reason) => {
    if (closed) return;
    onFinal?.();
    if (!ending) handlers.onLive(false, reason);
  };

  try {
    stream = await early?.catch(() => null);
    if (!stream || stream.getTracks().some((t) => t.readyState === 'ended')) stream = await getStream();
    stopCapture = await capture(stream, (data) => {
      if (closed) return;
      chunks.push(data.pcm);
      flush();
      handlers.onLevel(data.rms);
    });
  } catch (error) {
    if (stream) stopTracks(stream);
    hangUp(link);
    throw error;
  }

  link.onMessage = (m) => {
    if (closed) return;
    if (m.type === 'ready') { flush(); handlers.onLive(true); }
    if (m.type === 'partial') { partial = m.text; handlers.onText(m.text); }
    if (m.type === 'final') { finalText = m.text; handlers.onText(m.text); onFinal?.(); }
  };
  link.onDead = lost;
  if (link.dead) lost(link.dead);
  else if (link.ready) handlers.onLive(true);

  const release = () => {
    stopCapture();
    stopTracks(stream);
  };

  return {
    async finish() {
      if (closed) return { chunks, text: finalText || partial, answered: finalText !== null };
      release();
      ending = true;
      if (link.ready && !link.dead) {
        flush();
        await new Promise((resolve) => {
          onFinal = resolve;
          if (finalText !== null) resolve();
          link.socket.send(JSON.stringify({ type: 'end' }));
          setTimeout(resolve, 2500);
        });
      }
      closed = true;
      hangUp(link);
      return { chunks, text: finalText || partial, answered: finalText !== null };
    },
    cancel() {
      if (closed) return chunks;
      closed = true;
      release();
      hangUp(link);
      return chunks;
    },
  };
}
