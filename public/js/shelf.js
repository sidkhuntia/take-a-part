// The library: which books sit under each language, and, for the short scenes that are voiced on
// first listen, where their voices and word meanings come from (worker/books.js).

// [id, language, title in its own script, author]; the first of a language opens first
export const BOOKS = [
  ['idgah', 'Hindi', 'ईदगाह', 'Premchand'],
  ['panch', 'Hindi', 'पंच परमेश्वर', 'Premchand'],
  ['bade', 'Hindi', 'बड़े घर की बेटी', 'Premchand'],
  ['bail', 'Hindi', 'दो बैलों की कथा', 'Premchand'],
  ['rebati', 'Odia', 'ରେବତୀ', 'Fakir Mohan Senapati'],
  ['patent', 'Odia', 'ପେଟେଣ୍ଟ ମେଡିସିନ', 'Fakir Mohan Senapati'],
  ['katha', 'Odia', 'କଥାର ଲଥା', 'Madhusudan Rao'],
  ['tuntuni', 'Bengali', 'টুনটুনি আর বিড়াল', 'Upendrakishore Ray Chowdhury'],
  ['kabuli', 'Bengali', 'কাবুলিওয়ালা', 'Rabindranath Tagore'],
  ['kavi', 'Tamil', 'கவிராயனும் கொல்லனும்', 'Subramania Bharati'],
  ['ponni', 'Tamil', 'பொன்னியின் செல்வன்', 'Kalki'],
  ['diddubatu', 'Telugu', 'దిద్దుబాటు', 'Gurajada Apparao'],
  ['kanya', 'Telugu', 'కన్యాశుల్కం', 'Gurajada Apparao'],
  ['balika', 'Telugu', 'బాలికల కున్నపాటి బుద్ధి మనుషులకి లేందే!', 'Leo Tolstoy'],
  ['sakhar', 'Marathi', 'साखर व कैरी', 'A school reader of 1907'],
  ['kagdo', 'Gujarati', 'આનંદી કાગડો', 'Gijubhai Badheka'],
  ['koti', 'Kannada', 'ಕೋಟಿ ಚೆನ್ನಯ', 'Panje Mangesha Rao'],
  ['nagara', 'Kannada', 'ನಾಗರಹಾವೆ', 'Panje Mangesha Rao'],
  ['wolf', 'Malayalam', 'ചെന്നായും ആട്ടിൻ കുട്ടിയും', 'Aesop'],
  ['sawal', 'Punjabi', 'ਤਿੰਨ ਸਵਾਲ', 'Leo Tolstoy'],
  ['teaparty', 'English', 'A Mad Tea-Party', 'Lewis Carroll'],
  ['oz', 'English', 'The Wonderful Wizard of Oz', 'L. Frank Baum'],
  ['magi', 'English', 'The Gift of the Magi', 'O. Henry'],
];

// The Kids shelf: read through and judged fit for a child. Left off are stories of cholera and death,
// marriage quarrels, a bride price, a family left in a forest and a temple debate.
export const KIDS = new Set(['idgah', 'bail', 'katha', 'tuntuni', 'kabuli', 'kavi', 'balika', 'sakhar', 'kagdo', 'nagara', 'wolf', 'sawal', 'teaparty', 'oz']);

/** A language's books on the open shelf; the first one opens first. */
export const booksIn = (language, kids) => BOOKS.filter((b) => b[1] === language && (!kids || KIDS.has(b[0])));

// Names as Wikidata gives them in each language; a picture where Commons has a free one
// (public/authors/credits.txt).
export const AUTHORS = {
  premchand: { native: 'प्रेमचंद', picture: true },
  fakir: { native: 'ଫକୀର ମୋହନ ସେନାପତି', picture: true },
  upendra: { native: 'উপেন্দ্রকিশোর রায়চৌধুরী', picture: true },
  tagore: { native: 'রবীন্দ্রনাথ ঠাকুর', picture: true },
  bharati: { native: 'சுப்பிரமணிய பாரதி', picture: true },
  kalki: { native: 'கல்கி', picture: true },
  gurajada: { native: 'గురజాడ అప్పారావు', picture: true },
  school: { native: 'School reader', about: 'Bombay, 1907', picture: true },
  gijubhai: { native: 'ગિજુભાઈ બધેકા', picture: true },
  panje: { native: 'ಪಂಜೆ ಮಂಗೇಶರಾವ್', picture: true },
  aesop: { native: 'ഈസോപ്പ്', picture: true },
  tolstoy: { native: 'ਲਿਉ ਤਾਲਸਤਾਏ', picture: true },
  carroll: { native: 'Lewis Carroll', picture: true },
  baum: { native: 'L. Frank Baum', picture: true },
  henry: { native: 'O. Henry', picture: true },
  madhusudan: { native: 'ମଧୁସୂଦନ ରାଓ', picture: true },
  tolstoyTe: { native: 'లియో టాల్‌స్టాయి', picture: true, file: 'tolstoy' }, // the same face, named in Telugu
};

// id: [author, cover colour (dark enough for white text), the letter on the cover if not the title's first]
const COVERS = {
  idgah: ['premchand', '#0d5b47'], panch: ['premchand', '#b83a24'], bade: ['premchand', '#23399f'], bail: ['premchand', '#7d5200'],
  rebati: ['fakir', '#76193a'], patent: ['fakir', '#075f73'], katha: ['madhusudan', '#5b2a78'],
  tuntuni: ['upendra', '#8f4700'], kabuli: ['tagore', '#4a5a10'],
  kavi: ['bharati', '#8c2f0b'], ponni: ['kalki', '#14543c'],
  diddubatu: ['gurajada', '#123f6b'], kanya: ['gurajada', '#8f1d2c'], balika: ['tolstoyTe', '#7a2456'], nagara: ['panje', '#1d5c2f'],
  sakhar: ['school', '#2f5d1e'], kagdo: ['gijubhai', '#005c5c'], koti: ['panje', '#7a3b10'], wolf: ['aesop', '#2c4a7c'], sawal: ['tolstoy', '#5c3a21'],
  teaparty: ['carroll', '#8a1c4a', 'T'], oz: ['baum', '#14632f', 'Oz'], magi: ['henry', '#9a2a22', 'M'],
};

const first = (text) => (Intl.Segmenter ? [...new Intl.Segmenter().segment(text)][0].segment : [...text][0]);

/** How a book looks on the shelf. A reader's own page is not on it and keeps the app's colour. */
export function coverOf(id) {
  const book = BOOKS.find((b) => b[0] === id);
  if (!book) return null;
  const [author, colour, letter] = COVERS[id];
  // letter is the book's, on its cover; initial is the author's, where there is no picture of them
  return { author, colour, letter: letter || first(book[2]), initial: first(AUTHORS[author].native), ...AUTHORS[author] };
}

const PROBLEMS = {
  cap_visitor: 'You’ve used today’s new voices. Lines voiced before still play, and you can read on.',
  cap_day: 'New voices for these scenes are used up for today. Idgah and Rebati have all theirs.',
  cap_total: 'The credit for new voices in these scenes is used up. Idgah and Rebati have all theirs.',
};

const made = new Map(); // request -> the Worker's answer, so nothing is asked for twice in a visit

function ask(path, read) {
  if (!made.has(path)) {
    const answer = fetch(`/api/book/${path}`, { method: 'POST' }).then(async (r) => {
      if (r.ok) return read(r);
      throw Object.assign(new Error(path), { code: (await r.json().catch(() => ({}))).error });
    });
    answer.catch(() => made.delete(path));
    made.set(path, answer);
  }
  return made.get(path);
}
const clip = (path) => ask(path, async (r) => URL.createObjectURL(await r.blob()));

/** Give a library story the same voice() and lookup() a reader's own page has (own.js). */
export function attachBook(story) {
  const say = (line) => clip(`say?id=${story.id}&n=${line.n}`);
  story.voice = (line, me) => {
    const wanted = say(line);
    // have the cast's next line ready, so there is no gap
    const next = story.lines.find((l) => l.n > line.n && l.scene === line.scene && l.speaker !== me);
    if (line.speaker !== me && next) say(next).catch(() => {});
    return wanted.catch((e) => { throw new Error(PROBLEMS[e.code] || 'A voice couldn’t be made. Check your connection; you can carry on reading.'); });
  };
  story.ahead = say; // app.js asks for the cast's next voice while the reader reads
  story.lookup = async (line, i, word) => {
    const got = await ask(`words?id=${story.id}&n=${line.n}`, (r) => r.json()).catch((e) => {
      throw new Error(PROBLEMS[e.code] || 'The meaning couldn’t be looked up. Check your connection.');
    });
    story.english[line.n] = { t: got.t, m: got.m || [], r: got.r || [] };
    story.words[word] = { url: await clip(`word?id=${story.id}&n=${line.n}&i=${i}`).catch(() => '') };
  };
  return story;
}
