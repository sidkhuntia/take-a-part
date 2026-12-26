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
  ['tuntuni', 'Bengali', 'টুনটুনি আর বিড়াল', 'Upendrakishore Ray Chowdhury'],
  ['kabuli', 'Bengali', 'কাবুলিওয়ালা', 'Rabindranath Tagore'],
  ['kavi', 'Tamil', 'கவிராயனும் கொல்லனும்', 'Subramania Bharati'],
  ['ponni', 'Tamil', 'பொன்னியின் செல்வன்', 'Kalki'],
  ['diddubatu', 'Telugu', 'దిద్దుబాటు', 'Gurajada Apparao'],
  ['kanya', 'Telugu', 'కన్యాశుల్కం', 'Gurajada Apparao'],
  ['sakhar', 'Marathi', 'साखर व कैरी', 'A school reader of 1907'],
  ['kagdo', 'Gujarati', 'આનંદી કાગડો', 'Gijubhai Badheka'],
  ['koti', 'Kannada', 'ಕೋಟಿ ಚೆನ್ನಯ', 'Panje Mangesha Rao'],
  ['wolf', 'Malayalam', 'ചെന്നായും ആട്ടിൻ കുട്ടിയും', 'Aesop'],
  ['sawal', 'Punjabi', 'ਤਿੰਨ ਸਵਾਲ', 'Leo Tolstoy'],
  ['teaparty', 'English', 'A Mad Tea-Party', 'Lewis Carroll'],
  ['oz', 'English', 'The Wonderful Wizard of Oz', 'L. Frank Baum'],
  ['magi', 'English', 'The Gift of the Magi', 'O. Henry'],
];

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
