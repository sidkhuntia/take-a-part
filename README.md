# Take a Part

**[Watch the 90-second demo](https://takeapart.sidkhuntia.in/demo.mp4)** (recorded from the live app; a computer voice stands in for the slow reader).

**You speak it. Now read it.** <https://takeapart.sidkhuntia.in>

Many adults speak an Indian language fluently and read its script slowly. Take a Part gives them a reason to read aloud: a classic story, performed by an AI cast, where one part is yours: a character, or the narrator. The others speak, then the story stops at your line and waits until you read it.

No signup. Built for a phone. Made for the Sarvam AI Year-End Hackathon, track "Read More Books".

- **A shelf of 38 books in eleven languages.** Premchand's *Idgah* (Hindi) and Fakir Mohan Senapati's *Rebati* (Odia) in full, cut into 28 scenes, and 36 short pieces: more Premchand, Tagore's *Kabuliwala* and *The Postmaster*, Kalki's *Ponniyin Selvan*, *Kanyasulkam*, *Pride and Prejudice*, *Tom Sawyer*, *The Wizard of Oz* and others below. These are all the languages Bulbul v4 Flash speaks.

| Language | Scene from | Author |
| --- | --- | --- |
| Bengali | Tuntuni and the Cat | Upendrakishore Ray Chowdhury |
| Tamil | The Poet and the Blacksmith | Subramania Bharati |
| Telugu | Diddubatu | Gurajada Apparao |
| Marathi | Sugar and the Raw Mango | a 1907 Bombay school reader |
| Gujarati | The Cheerful Crow | Gijubhai Badheka |
| Kannada | Koti Chennaya | Panje Mangesha Rao |
| Malayalam | The Wolf and the Lamb | Aesop, translated on Wikisource |
| Punjabi | Three Questions | Tolstoy, in Punjabi by Abhai Singh |
| English | A Mad Tea-Party | Lewis Carroll |

Also on the shelf, each voiced the first time someone listens:

| Language | Scene from | Author |
| --- | --- | --- |
| Hindi | पंच परमेश्वर, बड़े घर की बेटी, दो बैलों की कथा | Premchand |
| Odia | ପେଟେଣ୍ଟ ମେଡିସିନ | Fakir Mohan Senapati |
| Bengali | Kabuliwala | Rabindranath Tagore |
| Tamil | Ponniyin Selvan | Kalki |
| Telugu | Kanyasulkam | Gurajada Apparao |
| English | The Wonderful Wizard of Oz, The Gift of the Magi | L. Frank Baum, O. Henry |
| Odia | କଥାର ଲଥା, a question-and-answer chain | Madhusudan Rao |
| Telugu | Little Girls Wiser than Men | Tolstoy, in Telugu by Bhamidipati Kameswararao |
| Kannada | ನಾಗರಹಾವೆ, a song to a snake | Panje Mangesha Rao |
| Hindi | गुल्ली-डण्डा, नमक का दारोगा | Premchand |
| Odia | ଗାରୁଡ଼ି ମନ୍ତ୍ର | Fakir Mohan Senapati |
| Bengali | Tuntuni and the King, The Postmaster | Upendrakishore Ray Chowdhury, Tagore |
| Tamil | The Horse’s Horns | Subramania Bharati |
| Telugu | The Three Hermits | Tolstoy, in Telugu |
| Marathi | The Wasp and the Bee | a 1907 Bombay school reader |
| Gujarati | The Little Frog | Gijubhai Badheka |
| Malayalam | The Tortoise and the Hare, The Lion and the Mouse | Aesop |
| Punjabi | How Much Land Does a Man Need? | Tolstoy, in Punjabi |
| English | The Selfish Giant, Pride and Prejudice, Tom Sawyer | Oscar Wilde, Jane Austen, Mark Twain |

- **Kids.** A second shelf with only the books fit for a child, in the language you chose: *Idgah* and *Two Bullocks*, *Tuntuni*, *Kabuliwala*, *The Cheerful Crow*, *Alice*, *Oz* and others (`KIDS` in `public/js/shelf.js`). The bring-your-own buttons are left off it. Above Start, a line tells the grown-up that the child's voice goes to Sarvam AI, that this site keeps no recording, that Sarvam may keep the audio and train on it, and that blocking the microphone sends nothing. **That line is not verifiable parental consent**, which India's DPDP Act requires for children's data and which Sarvam's privacy policy also requires for under-18s.

- **The cast goes at your pace.** The line being read is highlighted, and "Slower" slows the voices without changing their pitch.
- **Your line waits for you.** Words light up as they are heard. Slow reading and long pauses are fine. Restart or skip whenever you like. Nobody is scored.
- **Tap any word** to hear it, see it in English letters, and get its meaning in this sentence.
- **What's happening here?** A line can be explained in two plain English sentences (Gemma 4, an open-weight model on Sarvam's Token Factory).
- **See the scene.** Each scene has its own pencil drawing, each part keeps a face and a colour, and "Aa" makes the text bigger.
- **Hear yourself read it fluently.** After a scene, and only if you say yes, your lines are spoken in your own voice (Sarvam instant voice cloning). Not offered on the Kids shelf.
- **The radio play.** At the end the scene replays with your recorded lines in place of the AI voice, and you can save it.
- **Read your own page.** Photograph a page of any book. The text is read off it, the people who speak in it become parts, and the cast performs it with you. A page with no dialogue can be read in turns, line by line.
- **Paste or open a book.** Paste text, or open a .txt, EPUB or PDF. The file is opened on the phone; you pick a passage or a page, then a part.
- **Say it, then read it.** Tell something in your own words for up to 28 seconds. It is written down, without the ums and false starts, and becomes your reading. Your own sentences are the easiest first text there is.

## How it uses Sarvam

| Job | Product | When it runs |
| --- | --- | --- |
| Cast voices, word pronunciation | Bulbul v4 Flash (text to speech) | Books: once, ahead of time. Your own text: as each line is heard |
| Following your reading | Saaras v4 realtime speech to text | Live, only during your line |
| Speaker labels, word meanings, line translations | sarvam-105b-conversations | Books: once, ahead of time. Your own text: when the page is read, and on a word tap |
| Reading a photographed page | Document AI (Parse) | Live, once per page |
| Checking a photographed page before anything is performed | Sarvam Prism (decision model) | Live, once per page |
| Writing down what you said | Dictate | Live, streamed while you speak; the recording is uploaded whole only if that fails |
| Explaining a line | Gemma 4 on Token Factory | The first time anyone asks about that line, then kept |
| Your own voice, reading fluently | Instant voice cloning (Content Studio) | Only when you ask, one call per line |

The language models are called through Token Factory's OpenAI-style `/v2` endpoints (`/v2/chat/completions` and `/v2/systemone`). Gemma 4 is the open-weight one: on Hindi, Odia and Tamil lines it was about 0.3 seconds and short, where GLM 5.3 Flash took about a second and DeepSeek V4.1 Flash about two.

**Your voice.** `worker/voice.js` sends up to 15 seconds of your recorded lines to `/voices/clone` with one story line, and returns the audio. The words come from the story file by line number, so it can't be made to say anything else; no voice is saved at Sarvam or here; per visitor 3 credits a day, 30 for the life of the site. `worker/explain.js` has its own limits (12 credits for the life of the site).

For the books, everything except listening is generated once and served as static files, so reading one costs only speech to text. The Hindi and Odia books (672 lines, 2,813 words with audio and meanings) and the measurements below cost about 200 credits; the other nine scenes cost about 36.

```
phone ── microphone, 16 kHz PCM ──> Cloudflare Worker ──> Sarvam realtime STT
  ^                                   │ holds the key, counts seconds, enforces caps
  └──────── partial and final text ───┘
```

The recording used in the replay is made and kept in the browser tab. It is never stored on a server.

## Your own page, and your own words

```
photo ─> Document AI ─> split into lines (code) ─> Sarvam Prism ─> sarvam-105b ─> scene
                                                   safe to perform?  who speaks?
voice ─> Dictate ──────> split into lines (code) ─────────────────────────────────> scene
```

- **No model writes the text you read.** Code cuts what Document AI or Dictate returned into lines; 105B only answers with a speaker label per line. What OCR or Dictate got wrong stays wrong, so the page shows the text for you to check.
- **Prism screens the page.** A bill, ID, medical record or private letter is refused, as is anything sexual or abusive. On eight made-up and story texts it scored the three private ones 0.96 or higher and the rest 0.024 or lower.
- **We tried Prism for speakers too and kept 105B.** On three hand-labelled passages (65 lines: two from Idgah, one from the Tea-Party) 105B got 60 right and Prism 57. The first run had said the opposite; that was our prompt letting 105B's labels slip out of line.
- **Caps** (in the same Durable Object): per visitor per day 3 pages, 5 tellings and 6 credits; 30 credits a day for everyone; 120 credits for the life of the site. The voice and meaning endpoints accept only text the Worker has signed, so they can't be used to speak something else.
- **Nothing is kept by this site.** The browser shrinks the photo (which also drops its location data) before sending it. Sarvam keeps documents for its own retention period (its docs say up to 45 days), and the screen says so before you send one.

## The shelf, and what it costs

The twelve newer pieces ship as text only. Their voices and word meanings are made by the Worker (`worker/books.js`) the first time anyone asks, then kept in its Durable Object, so each is paid for once: about 20 credits if every line of all twelve is heard. The Worker reads the line from its own data, so a caller can choose a line but never what is said. Caps: 6 new credits per visitor per day, 15 a day for everyone, 40 for the life of the site.

Your own text: a pasted or opened passage (up to about 900 characters) goes through the same path as a photographed page, without the photograph: Prism checks it, 105B labels who speaks, Bulbul voices each line as it is heard. A PDF page is drawn on the phone (with pdf.js) and read by Document AI like a photo, which handles Indian scripts better than a PDF's text layer.

The shelf, the book page and the stage are plain HTML and CSS (`public/js/app.js`). Titles use a condensed cut of Anek trimmed to the letters on the shelf (`tools/fonts.py`); author pictures are pencil-style drawings made with Codex from older pictures (sources and licences in `public/authors/credits.txt`).

## The story text is the author's, to the letter

`tools/fetch_sources.py` downloads every story from Wikisource (page, revision and checksum are recorded in `sources/sources.json`). The performed script is a list of exact slices of that file, and `tools/cast/verify.mjs` fails the deploy if anything is invented, dropped or reordered. Printed oddities are kept rather than "corrected". The nine short scenes are unbroken excerpts between a recorded start and end; the few fixes (picture captions, a word broken across a line) are listed in `sources/sources.json`.

For Idgah and Rebati, `sarvam-105b` drafted who speaks each part; every unit was then checked by hand, and 152 of 878 draft labels were changed. The other 36 pieces were labelled by hand. In the Odia chain and the Kannada song, which print no speakers, the two parts are a way of sharing the reading. The reviewed labels are in `content/review/`.

## When a line counts as read

We measured realtime speech to text on synthetic readers (normal, slow, word by word, skipped word, wrong word, half a line, another sentence, silence, noise), 8 lines per language. `node tools/stt/measure.mjs synth` reproduces it.

| Reading | Hindi | Odia |
| --- | --- | --- |
| Normal, slow, word by word, or noisy room: line accepted | 32 of 32 | 32 of 32 |
| A different sentence, silence or noise alone: line accepted | 0 of 14 | 0 of 14 |
| A skipped word that the transcript contained anyway | 1 of 8 | 4 of 8 |
| A wrong word that the transcript "corrected" | 1 of 8 | 4 of 8 |

So the rule is deliberately modest:

- A line is accepted once 60% of its words are heard in order, with spelling differences folded (nukta, long and short vowels, glued words). Below that the app offers another go, and keeping the recording anyway is one tap.
- Only hearing the last word ends a turn quickly (quicker still when what was heard ends on the whole word and you have not been pausing mid-line). Until then the app waits 12 seconds or more, because a slow reader stuck on a word has not finished. Done is always there, and once enough is heard and you go quiet the screen asks "Finished? Tap Done." Looking a word up mid-line keeps what was already read.
- **The app never tells you a word was right or wrong.** The transcript cannot support that claim, especially in Odia.
- **No keyterm hints.** Biasing toward the expected words barely changed accuracy, but it made the model hear those words in silence: one silent Odia recording came back as ମୁଁ ପାଠ ପଢ଼ିବି ("I will study"), straight from the line the reader was meant to say.

These measurements cover Hindi and Odia only. The other nine languages use the same rule, with spelling folds for their scripts, and have not been measured.

The rule is in `public/js/follow.js`.

## How long you wait

Measured on the live site on 26 December 2026, before and after connecting ahead of the turn and streaming Dictate. Three lines of Idgah and one 15 second telling, from a Mac, with recorded audio played in place of a microphone. `node tools/test/speed.mjs read|tell` reproduces it. No phone has been measured.

| Wait | Before | After |
| --- | --- | --- |
| Cast stops to listening with live words | 0.7 to 0.8 s (1.1 to 1.3 s if the mic takes 0.5 s to open) | 0.13 s |
| Your voice to the first word lit | 0.5 to 1.0 s | 0.5 to 0.9 s |
| You finish a line to the next one playing | 2.0 to 2.4 s | 1.3 to 1.6 s |
| Telling: your voice to words on screen | after Done (16 s) | 0.5 to 0.6 s |
| Telling: Done to the text ready | 0.8 to 1.0 s | 0.4 s |

- The listening connection opens up to 3 seconds before your turn and the microphone in the last second. Nothing is recorded or sent until the turn, so it costs no credit; the Worker drops a connection that gets no audio for 15 seconds.
- Retry, or coming back from a word, still connects at the turn. Recording starts at once; words light up about half a second later.

## What we learned about the APIs

- With manual endpointing, send `speech_start` with the first audio, not when the session opens: sent about 3 seconds early, no partial transcripts came back until the end.
- Realtime STT is quick and accurate for both languages. Odia is `or-IN` there and `od-IN` everywhere else.
- Keyterms can produce text from silence (above). Silence can also come back as a short word, such as हाँ.
- We planned to use the Transliteration API for the English letters and moved to spelling rules (`tools/words/romanize*.mjs`). It is often natural on a whole Hindi line, but it also invented spellings (दूकानदार as "thekandar", पूछा as "puchheya", Odia ମାଇକିନିଆ as "Mycenae"). A learner cannot tell an invented spelling from a real one; plain rules can't invent.
- For literary lines, the translation models (mayura and sarvam-translate) often missed the meaning. A chat model given the story context did much better.
- `sarvam-105b` reasons by default and can spend the whole token budget before answering. `sarvam-105b-conversations` was accurate and far cheaper for labelling and glossing.

## Spending limits

The Worker counts every second of audio in a Durable Object: 480 seconds per visitor per day, 90 minutes per day for everyone, and a lifetime ceiling. At a limit the app keeps working: you read, tap Done, and your voice still goes into the play.

`tools/test/own.mjs` covers your own page and words in a browser: the sample page, a word tap, two lines read aloud, the radio play, saving, a telling read back, and one line of Idgah. It costs about 2.5 credits a run.

## Run it

```sh
pnpm install
printf 'SARVAM_API_KEY=your-key\nTEST_KEY=any-long-string\n' > .dev.vars   # git-ignored
pnpm dev                       # http://localhost:8787
pnpm run deploy                # verifies the scripts, then deploys
```

To rebuild the content you need a key in `~/.config/take-a-part/sarvam.env` and ffmpeg:

```sh
uv run tools/fetch_sources.py
node tools/cast/build.mjs && node tools/cast/verify.mjs
node tools/audio/lines.mjs
node tools/words/gen.mjs text all && node tools/words/gen.mjs audio all   # add story ids to limit it
```

## Tests

`tools/test/run.mjs` drives a real browser, plays audio into the page in place of a microphone, and talks to the real Sarvam API: every line of every character in the Hindi and Odia stories, then slow, word-by-word, wrong, silent and noisy readings, restart and skip, a denied microphone, a lost network, an exhausted cap, and layout checks on phone and desktop.

```sh
BASE=https://takeapart.sidkhuntia.in node tools/test/run.mjs
```

It reads the test key from `~/.config/take-a-part/test.key`. The nine short scenes are not in this suite: each had one line read on the live site, and was accepted.

## Limits

- Tested with synthetic voices only so far. Real slow readers will find things we have not.
- The nine short scenes are lightly tested, and no native speaker has checked their meanings or romanization.
- Some are older or literary language (Telugu, Kannada, Marathi, Punjabi), harder than everyday speech.
- Word meanings and translations are drafted by sarvam-105b-conversations, then proofread line by line by an AI reviewer (`content/overrides/`), not by a native speaker. Some will still be wrong, Odia especially. The draft attached meanings to neighbouring words in places, so each meaning now has to come back beside its own word.
- Odia recognition fills in words more readily than Hindi, so a mumbled Odia line may be accepted.
- Your own page has been tried on rendered pages in Hindi, Odia and English, not on photographs of real books, and not in the other eight languages.
- Speakers on your own page are unchecked. A person called two things (ଜେଜୀ and ବୁଢ଼ୀ) can show up as two parts. Taking turns doesn't depend on the labels.
- A long page is cut after about 900 characters, and Sarvam may label a page of short lines as a table (its text is kept).

## Credits and licences

The original works are in the public domain. Transcriptions and the Malayalam translation are from Wikisource, CC BY-SA 4.0; each story's page and licence are recorded in `sources/sources.json`. Typeface: Anek by Ek Type, SIL Open Font License. Author pictures are from Wikimedia Commons, each with its licence in `public/authors/credits.txt`. PDF pages are drawn with [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0). Voices, listening and language models by [Sarvam AI](https://www.sarvam.ai).
