# Take a Part

**You speak it. Now read it.** <https://takeapart.sidkhuntia.in>

Many adults speak an Indian language fluently and read its script slowly. Take a Part gives them a reason to read aloud: a classic story, performed by an AI cast, where one character is you. The others speak, then the story stops at your line and waits until you read it.

No signup. Built for a phone. Made for the Sarvam AI Year-End Hackathon, track "Read More Books".

- **Stories:** Premchand's *Idgah* (Hindi) and Fakir Mohan Senapati's *Rebati* (Odia), both in full, cut into 28 scenes.
- **The cast goes at your pace.** The line being read is highlighted, and "Slower" slows the voices without changing their pitch.
- **Your line waits for you.** Words light up as they are heard. Slow reading and long pauses are fine. Restart or skip whenever you like. Nobody is scored.
- **Tap any word** to hear it, see it in English letters, and get its meaning in this sentence.
- **The radio play.** At the end the scene replays with your recorded lines in place of the AI voice, and you can save it.

## How it uses Sarvam

| Job | Product | When it runs |
| --- | --- | --- |
| Cast voices, word pronunciation | Bulbul v4 Flash (text to speech) | Once, ahead of time |
| Following your reading | Saaras v4 realtime speech to text | Live, only during your line |
| Speaker labels, word meanings, line translations | sarvam-105b-conversations | Once, ahead of time |

Everything except listening is generated once and served as static files, so a visitor costs only speech to text. The whole library (672 lines, 2,813 words with audio and meanings) and the measurements below cost about 200 credits.

```
phone ── microphone, 16 kHz PCM ──> Cloudflare Worker ──> Sarvam realtime STT
  ^                                   │ holds the key, counts seconds, enforces caps
  └──────── partial and final text ───┘
```

The recording used in the replay is made and kept in the browser tab. It is never stored on a server.

## The story text is the author's, to the letter

`tools/fetch_sources.py` downloads both stories from Wikisource (page, revision and checksum are recorded in `sources/sources.json`). The performed script is a list of exact slices of that file, and `tools/cast/verify.mjs` fails the deploy if anything is invented, dropped or reordered. Printed oddities are kept rather than "corrected".

`sarvam-105b` drafted who speaks each part; every unit was then checked by hand, and 152 of 878 draft labels were changed. The reviewed labels are in `content/review/`.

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
- Only hearing the last word ends a turn quickly. Until then the app waits 12 seconds or more, because a slow reader stuck on a word has not finished. Done is always there. Looking a word up mid-line keeps what was already read.
- **The app never tells you a word was right or wrong.** The transcript cannot support that claim, especially in Odia.
- **No keyterm hints.** Biasing toward the expected words barely changed accuracy, but it made the model hear those words in silence: one silent Odia recording came back as ମୁଁ ପାଠ ପଢ଼ିବି ("I will study"), straight from the line the reader was meant to say.

The rule is in `public/js/follow.js`.

## What we learned about the APIs

- Realtime STT is quick and accurate for both languages. Odia is `or-IN` there and `od-IN` everywhere else.
- Keyterms can produce text from silence (above). Silence can also come back as a short word, such as हाँ.
- We planned to use the Transliteration API for the English letters and moved to spelling rules (`tools/words/romanize_*.mjs`). It is often natural on a whole Hindi line, but it also invented spellings (दूकानदार as "thekandar", पूछा as "puchheya", Odia ମାଇକିନିଆ as "Mycenae"). A learner cannot tell an invented spelling from a real one; plain rules can't invent.
- For literary lines, the translation models (mayura and sarvam-translate) often missed the meaning. A chat model given the story context did much better.
- `sarvam-105b` reasons by default and can spend the whole token budget before answering. `sarvam-105b-conversations` was accurate and far cheaper for labelling and glossing.

## Spending limits

The Worker counts every second of audio in a Durable Object: 480 seconds per visitor per day, 90 minutes per day for everyone, and a lifetime ceiling. At a limit the app keeps working: you read, tap Done, and your voice still goes into the play.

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
node tools/words/gen.mjs text && node tools/words/gen.mjs audio
```

## Tests

`tools/test/run.mjs` drives a real browser, plays audio into the page in place of a microphone, and talks to the real Sarvam API: every line of every character in both stories, then slow, word-by-word, wrong, silent and noisy readings, restart and skip, a denied microphone, a lost network, an exhausted cap, and layout checks on phone and desktop.

```sh
BASE=https://takeapart.sidkhuntia.in node tools/test/run.mjs
```

It reads the test key from `~/.config/take-a-part/test.key`.

## Limits

- Tested with synthetic voices only so far. Real slow readers will find things we have not.
- Word meanings and translations are drafted by sarvam-105b-conversations, then proofread line by line by an AI reviewer (`content/overrides/`), not by a native speaker. Some will still be wrong, Odia especially. The draft attached meanings to neighbouring words in places, so each meaning now has to come back beside its own word.
- Odia recognition fills in words more readily than Hindi, so a mumbled Odia line may be accepted.

## Credits and licences

Stories by Premchand (1880–1936) and Fakir Mohan Senapati (1843–1918) are in the public domain. Transcriptions are from Hindi and Odia Wikisource, CC BY-SA 4.0. Typeface: Anek by Ek Type, SIL Open Font License. Voices, listening and language models by [Sarvam AI](https://www.sarvam.ai).
