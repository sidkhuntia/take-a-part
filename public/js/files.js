// Opening a reader's own file on their phone: .txt, .epub or .pdf. Nothing is uploaded here.
// Text files give paragraphs to pick from; a PDF gives pages to draw, and the chosen page is read
// the same way as a photograph (own.js), which copes with Indian scripts far better than a PDF's
// own text layer does.

const MAX_BYTES = 40_000_000;
const CHUNK = 60; // paragraphs shown at a time

const tidy = (s) => s.replace(/\s+/g, ' ').trim();

/** Plain text to paragraphs: blank lines divide them; without any, every line is one. */
export function paragraphs(text) {
  const blocks = /\n[^\S\n]*\n/.test(text) ? text.split(/\n[^\S\n]*\n+/) : text.split('\n');
  return blocks.map(tidy).filter(Boolean);
}

const sections = (all) => Array.from({ length: Math.ceil(all.length / CHUNK) }, (_, k) => ({
  title: `Part ${k + 1}: ${[...all[k * CHUNK]].slice(0, 30).join('')}…`,
  paragraphs: all.slice(k * CHUNK, (k + 1) * CHUNK),
}));

function decode(buffer) {
  const head = new Uint8Array(buffer.slice(0, 2));
  if (head[0] === 0xff && head[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer);
  if (head[0] === 0xfe && head[1] === 0xff) return new TextDecoder('utf-16be').decode(buffer);
  return new TextDecoder().decode(buffer);
}

/* ---------- EPUB: a zip of web pages ---------- */

async function unzip(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let i = 0, n = view.getUint16(end + 10, true); i < n; i++) {
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
    files.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.offset + 30 + view.getUint16(f.offset + 26, true) + view.getUint16(f.offset + 28, true);
    let data = new Blob([new Uint8Array(buffer, start, f.size)]);
    if (f.method === 8) data = await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    return data.text();
  };
}

const join = (base, href) => decodeURIComponent(new URL(href, `http://x/${base}`).pathname.slice(1));

async function epub(buffer) {
  const read = await unzip(buffer);
  const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
  const container = xml(await read('META-INF/container.xml'));
  const opfPath = container.querySelector('rootfile').getAttribute('full-path');
  const opf = xml(await read(opfPath));
  const items = new Map([...opf.querySelectorAll('manifest > item')].map((i) => [i.getAttribute('id'), i.getAttribute('href')]));
  const chapters = [];
  for (const ref of [...opf.querySelectorAll('spine > itemref')].slice(0, 300)) {
    const href = items.get(ref.getAttribute('idref'));
    const html = href && await read(join(opfPath, href));
    if (!html) continue;
    // a parsed document runs no scripts and loads nothing
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const blocks = [...doc.body.querySelectorAll('p, h1, h2, h3, h4, li, blockquote, div')]
      .filter((el) => !el.querySelector('p, h1, h2, h3, h4, li, blockquote, div'));
    const found = blocks.map((el) => tidy(el.textContent)).filter(Boolean);
    const all = found.length ? found : paragraphs(doc.body.textContent);
    if (all.join('').length < 40) continue; // a cover or a title page
    const title = tidy(doc.body.querySelector('h1, h2, h3')?.textContent || '') || [...all[0]].slice(0, 40).join('');
    for (let k = 0; k < all.length; k += CHUNK) chapters.push({ title: k ? `${title} (continued)` : title, paragraphs: all.slice(k, k + CHUNK) });
  }
  return chapters;
}

/* ---------- PDF ---------- */

async function pdf(buffer) {
  // loaded only when a PDF is opened: it is larger than the rest of the app put together
  const pdfjs = await import('/vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise;
  return {
    pages: doc.numPages,
    /** Page n (from 1) as a canvas, no side longer than `size`. */
    async draw(n, size) {
      const page = await doc.getPage(n);
      const at1 = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: size / Math.max(at1.width, at1.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      return canvas;
    },
  };
}

/** { chapters: [{ title, paragraphs }] } or { pdf: { pages, draw } }. Throws with a message to show. */
export async function open(file) {
  if (file.size > MAX_BYTES) throw new Error('That file is over 40 MB. Try a smaller one, or paste the part you want.');
  const name = file.name.toLowerCase();
  const kind = name.endsWith('.pdf') || file.type === 'application/pdf' ? 'pdf' : name.endsWith('.epub') || file.type === 'application/epub+zip' ? 'epub' : 'txt';
  try {
    const buffer = await file.arrayBuffer();
    if (kind === 'pdf') return { pdf: await pdf(buffer) };
    const chapters = kind === 'epub' ? await epub(buffer) : sections(paragraphs(decode(buffer)));
    if (!chapters.length) throw new Error('empty');
    return { chapters };
  } catch (error) {
    console.error('open', error.message);
    const why = {
      pdf: 'That PDF couldn’t be opened. If it has a password, photograph the page instead.',
      epub: 'That EPUB couldn’t be opened. A copy-protected book can’t be read here; photograph the page instead.',
      txt: 'That file has no text we could read. Use a .txt, .epub or .pdf file.',
    };
    throw new Error(why[kind]);
  }
}
