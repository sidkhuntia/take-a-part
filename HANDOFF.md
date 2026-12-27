# Handoff: Take a Part

**Live:** <https://takeapart.sidkhuntia.in>  
**Code:** <https://github.com/sidkhuntia/take-a-part>  
**Deadline:** submissions close 12 AM IST on 30 December 2026.

## Already done for you

The leaderboard update was sent on 25 December and accepted for review (about 3 hours). It contained your registered email, the repo link, the live link and three products: Sarvam 105B, Saaras and Bulbul. Name, team, Discord and demo video were left blank.

## Added 26 December: Kids

The shelf has two tabs, "All stories" and "Kids" (link: <https://takeapart.sidkhuntia.in/?kids=1>). Kids follows the language dropdown. Which books are on it is the `KIDS` list in `public/js/shelf.js`.

- **Three new pieces,** so Odia, Telugu and Kannada aren't empty: Madhusudan Rao's chain rhyme *କଥାର ଲଥା* (cut before a line with a crude word), Tolstoy's two girls and a puddle in Bhamidipati Kameswararao's Telugu (the one scan page that is whole, so it stops when Akulya blames Malasha), and Panje Mangesha Rao's *ನಾಗರಹಾವೆ*. No native speaker has checked them. The Kannada Wikisource typing has ಕೊಳಲನ್ನೂ ಮನೆ, which looks like a typo for the song's usual wording; it is kept as typed. Madhusudan Rao's picture (added later the same day) is drawn from a CC BY 4.0 portrait posted by the Government of Odisha.
- **Before you invite children:** the note above Start is not verifiable parental consent (India's DPDP Act). Sarvam's privacy policy says its services are not directed at under-18s, that they may not use them without verifiable parental consent, that inputs are kept (30 days by default, configurable) and used for training unless the account holder opts out. **Turn training off in your Sarvam account settings.** To stop sending children's voices altogether, listening could be off in Kids until a grown-up turns it on.

## Added 26 December: the shelf design

You picked design B. A phone now has three screens: the shelf (one language at a time, chosen from a dropdown that starts on Hindi; books under their authors' pictures), the book (scene and part) and the stage, where your line moves into a large panel in the book's colour. A wide window shows the shelf and the book side by side.

- **After adding a book or author,** run `uv run --with fonttools --with brotli --with uharfbuzz python tools/fonts.py`. The title font keeps only the letters on the shelf.
- **Pictures** are pencil-style drawings made with Codex (`gpt-6.2-sol`) from older pictures; sources and licences are in `public/authors/credits.txt`. Panje Mangesha Rao and the 1907 school reader get a drawing of books, not a face. Gijubhai's was drawn from a photograph that English Wikipedia marks non-free; delete `gijubhai.jpg` and its `picture` flag to drop it. Change the `?v=` in `app.js` when you replace a picture.
- **Tested** with listening and paid calls faked, in Chromium and WebKit: **not on a real phone**, and no real reading has gone through the new panel.

## Added 26 December: a shelf of books, and import

- **Nine new scenes** (three Premchand, Fakir Mohan, Tagore, Kalki, Gurajada, Baum, O. Henry), chosen from the shelf. Voices are made on first listen and kept (`worker/books.js`), capped at 6 credits per visitor per day, 15 a day, 40 ever. To see the total: the `bookEver` field of `/api/usage`.
- **Paste text or open a .txt, EPUB or PDF**, then pick a passage and a part. Uses the own-page caps, plus 6 texts per visitor per day.
- **Not tested:** a real phone, a real published EPUB or a scanned PDF, and the new caps at their daily and lifetime limits. No native speaker has checked the speaker labels or the voices of the new scenes.

## Added 26 December: nine more languages

Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi and English are live, one short scene each, next to Hindi and Odia. That is every language Bulbul v4 Flash speaks. Scripts are the Wikisource text letter for letter (`tools/cast/verify.mjs`), speakers were labelled by hand, and meanings are machine-written.

This cost about **37 of the 100 credits** you allowed (36.3 for voices and word data, under 1 for listening).

Testing was deliberately light: one line per language read on the live site with the app's own voice as the reader (all 11 accepted), and screenshots at phone and desktop width. The nine new scenes have not been played to the end, and the full test passes below ran on the Hindi and Odia build before this change.

## Added 26 December: your own page, and your own words

Two buttons on the start screen, live and in the public code:

- **Read your own page:** a photo goes to Document AI, Sarvam Prism checks it isn't someone's bill or letter, Sarvam 105B says who speaks each line, and Bulbul voices it. There is a sample Hindi page for anyone without a book at hand.
- **Say it, then read it:** up to 28 seconds of speech is written down by Dictate and becomes the reading.

**Products to list on the leaderboard now:** Sarvam 105B, Saaras, Bulbul, **Document AI, Sarvam Prism, Dictate**. Send the update yourself; it has not been sent.

- **Token Factory: your call.** Sarvam's docs say Token Factory is how 105B and Prism are called, and the code uses its `/v2` endpoints. No open-weight model is used, so claim it only if you are happy with that.
- **Do not list Mayura translate.** The app doesn't use it. `tools/lib/sarvam.mjs` has an unused helper left from the trials.
- **Not used:** Voice Agents, Content Studio, Cowork. None fitted a reading app.

**Caps on the new paid calls** (`worker/own.js`): per visitor per day 3 pages, 5 tellings and 6 credits; 30 credits a day for everyone; 120 credits ever. A page read to the end costs about 2 credits. Testing used about 6 of the 120. To see the total: `curl "https://takeapart.sidkhuntia.in/api/usage?test=$(cat ~/.config/take-a-part/test.key)"` (`ownEver`).

**Spend for this:** 14.7 of the 35 credits allowed.

**Tested:** `tools/test/own.mjs` passed on the live site (sample page, a word tap, two page lines read aloud, radio play, saving, a telling read back, one Idgah line). Locally, rendered Odia and English pages went through, and a bill was refused (also checked live).

**Not tested:** a real photograph of a real book, a real phone, a real iPhone recording (an MP4 file made on the Mac was accepted), the other eight languages on your own page, and the caps at their daily and lifetime limits (only the per-visitor count was reached).

**Worth 10 minutes of your time:** photograph an Odia page and a Hindi page from real books.

## Added 26 December: less waiting

Timings before and after are in the README ("How long you wait"). The main changes: the next turn is connected ahead, the story moves on without waiting for the final transcript, and "Say it, then read it" streams to Dictate (`/api/own/live`), with the old upload as fallback.

**Try on your phone, above all an iPhone:** the microphone now opens during the last second of the voice before your line. Listen for that voice dipping, jumping or cutting out. If it does, remove the `micAhead()` call in `getReady` (`public/js/app.js`).

A telling now counts against the 5 a day when you start speaking, not when you finish.

## Added 27 December: more books, the video, voice and Token Factory

- **38 books in eleven languages** (15 new). Each has a hand-labelled cast and is verified verbatim against its source. Their voices are made the first time someone listens, within the shelf-book caps. No native speaker has checked the labels or voices; the Punjabi voices all sound male, so the two sisters in that story use Hindi voices speaking Punjabi.
- **Reading view:** a drawing for every scene, a face beside each speaker, and an "Aa" text size button.
- **"What's happening here?"** uses Gemma 4 on Token Factory (`worker/explain.js`). Caps: 12 credits in total, 4 a day.
- **Hear yourself read it fluently** (voice cloning) is live (`worker/voice.js`). Caps: 30 credits in total, 10 a day, 3 per visitor. It is hidden on the Kids shelf. To turn it off, set `VOICE` to anything but `on` in `wrangler.jsonc` and deploy.
- **Demo video:** https://takeapart.sidkhuntia.in/demo.mp4, 88 seconds, recorded from the live app. The slow reader in it is a computer voice, and the video says so. Sent to the leaderboard on 27 December with Token Factory and Content Studio added; review takes about 3 hours.

## What only you can do

In order of value:

1. **Try it on your own phone** and read a few lines the way you really read. Nothing has been tried on a real phone or by a real slow reader.
2. **Record the 61 test takes**, if you have 15 minutes: `node tools/record/server.mjs`, open <http://127.0.0.1:8787>, then `node tools/stt/measure.mjs mine`. This replaces the synthetic readers behind the acceptance rule. None have been recorded.
3. **Check some Odia as a reader of it.** Word meanings in the opening scenes, and Rebati line 42 (`ଆହା, ମା' ଛେଉଣ୍ଡଟି…`): the text gives it to Rebati, though it sounds like her mother.
4. **Replace the demo's reader with your own voice**, if you like: script in `docs/demo-script.md`. A real slow reader is more convincing than the stand-in.
5. **Posts** go out by themselves until 30 December; nothing to do.
6. **Send product feedback** if you want to (`docs/product-feedback.md`, 8 points).
7. **Make the final submission** through the hackathon's Discord before 12 AM IST on 30 December (the start of that day). It is worth 20 more points than "Building".

## Credits

**About 388 in total:** 351 against your first cap of 400, then about 37 against the later 100. Sarvam's billing page showed 748.83 of 1,100 credits left on 25 December, so expect about 712 now (an estimate; the page has not been checked since). The first 351 were 206 for voices, word data and measurement and about 148 for listening during tests and reviews. That is over the target of 300: the extra went on repeat full test passes after each round of fixes. A full pass costs about 14, so leave testing light from here.

Judges' listening is capped in `worker/index.js`: about 43,000 seconds remain under the lifetime limit (roughly 350 credits). Raise `totalSeconds` if the site gets busy.

## What was tested, and how

A browser plays audio into the page in place of a microphone, and the page talks to the real Sarvam API (`tools/test/run.mjs`).

**The Hindi and Odia build passed two full runs in a row on the live site: 86 of 86 both times, with 165 lines read in each and none asked for another go.** The readers are the app's own text-to-speech clips, so this shows the app works, not how well it follows a real person.

- Every line of every character in both stories.
- Slow, word-by-word, wrong, half-finished, silent and noisy readings; a long pause; a stuck reader; late transcript rewrites.
- Restart, skip, pause, previous and next, word tap mid-line, the radio play, saving the audio.
- Denied microphone, lost network, dropped listening socket, exhausted usage cap, double taps, leaving with a recording.
- One WebKit run of a whole scene, and layout checks on phone and desktop.
- `tools/cast/verify.mjs` proves all 11 performed scripts are the source text, letter for letter.
- Eight reviews by a fresh AI agent acting as a first-time judge. The eighth found nothing important. The final build only adds fixes for its minor points and has not had a ninth review.

## Decisions I made

- **English letters come from spelling rules, not the Transliteration API.** The API invented spellings (दूकानदार came out as "thekandar").
- **Meanings and line translations come from sarvam-105b-conversations, not the translate API,** which often missed literary lines.
- **The books use text to speech, realtime speech to text and chat.** Your own page and words add Document AI, Sarvam Prism and Dictate (section above).
- **No keyterm hints,** although you suggested them: with hints, a silent recording came back as the line you were meant to say.
- **A line is accepted at 60% of words heard,** and the app never calls a word right or wrong. Odia recognition silently "corrects" about half of wrong words.
- **The cast is highlighted line by line,** as you asked. One review wanted word-by-word highlighting; it could be done by running the cached clips through speech to text once (about 37 credits). I added a "Slower" button instead.
- **The Odia opening scene starts you as the grandmother.** Rebati's own lines there were too far apart. You can still pick Rebati.
- **Printed oddities are kept:** के पैसे, पाठ for आठ, ପାଟ and others.
- **Limits:** 480 seconds of listening per visitor per day, 90 minutes a day for everyone, 60,000 seconds ever (testing has used part of it).
- **Not built:** two friends taking two parts.

## Known weaknesses

- Tested only with synthetic readers. Real hesitation, accents and room noise are untested.
- The nine new languages are barely tested, their acceptance rule is unmeasured, and no native speaker has checked their meanings or romanization. Telugu, Kannada, Marathi and Punjabi use older or literary language.
- Not tried on a real iPhone or Android phone.
- Word meanings are machine-written and proofread by an AI, not a native speaker. Expect mistakes, mostly in Odia.
- A mumbled Odia line may be accepted.
- Saved audio is a WAV file, which is large and awkward to share.
- Some scenes are mostly narration. The picker says how long you wait for your first line.
- Cloudflare's zone settings add an analytics beacon and a report-only security header to the site. The app does not; turn them off in the dashboard if you want.

## Left running on this Mac

- `caffeinate` (ends by itself around 27 December; this Mac is already set never to sleep, so the check-ins don't depend on it).
- The recorder on 127.0.0.1:8787.
- Daily check-ins scheduled into this thread for 26–29 December at 11:00 IST. They make no paid Sarvam calls.
