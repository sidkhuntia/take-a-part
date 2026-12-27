# Take a Part: progress log

Resume from here after a context reset. Newest state at the top of each section.

## The brief (from the owner)

- Sarvam AI Year-End Hackathon, track "Read More Books". Submissions close 12 AM IST 30 Dec 2026.
  Page: https://www.sarvam.ai/year-end-hackathon (FAQ at /faq). Judges are 90% of the score, leaderboard 10%.
- Pitch: "You speak it. Now read it." Adults who speak an Indian language but read it slowly. The owner is user one (Hindi and Odia, reads both slowly).
- Flow (mobile first, no signup): pick story and character, cast performs lines in distinct voices with the line highlighted, it waits on your line and accepts slow imperfect reading (retry/skip), tap any word to hear it with English letters and meaning, then the scene replays as a radio play with your lines in it.
- Stories: Premchand "Idgah" (Hindi, default), Fakir Mohan Senapati "Rebati" (Odia). Text only from a recorded public-domain source, never from memory. Code verifies the performed script is verbatim (nothing invented or dropped). Check every speaker attribution. Then more stories, then two friends taking two parts.
- Sarvam: bulbul:v4-flash (no word timings, one clip per line), saaras:v4 (keyterms max 50; realtime WS), sarvam-105b (line splits, meanings), translate/transliterate for word tap. Odia is od-IN everywhere except or-IN on realtime STT. Pre-generate all cast audio and splits so a visitor costs only speech-to-text. Never grade the reader.
- Testing: real API, deployed site, owner's recordings plus TTS audio played as the mic. Both stories start to finish, every character, slow and wrong reading, silence, noise, retry, skip, denied mic, lost network, exhausted cap. Desktop and 390x844 screenshots. Done = two full passes in a row, a fresh first-time-judge reviewer finds nothing important, README, demo video script and draft social posts exist. Then stop looping and write HANDOFF.md (live link, credits spent, tests, decisions, weaknesses, what only the owner can do).
- A stranger can understand and finish one scene in about 90 seconds.
- Credits: hard cap 400 for build and test, aim about 300. Log every paid call here; cache so nothing is paid twice. Rest is for judges: cap per visitor and per day, key server-side.
- Social posts tag @SarvamAI and @SarvamForDevs with #SarvamYearEndHackathon. The owner posts them on X and will share links; submit those links to the leaderboard form.
- Never commit the key or voice recordings. Unattended: never stop to ask; decide, record, move on.

## Setup facts

- Repo: https://github.com/sidkhuntia/take-a-part (public). Remote uses SSH host alias `personal`. Commits are signed and use the GitHub noreply address (repo-local config).
- Live: https://takeapart.sidkhuntia.in (Worker `take-a-part`, custom domain). `pnpm exec wrangler` is logged in.
- Sarvam key: `~/.config/take-a-part/sarvam.env` (chmod 600, never print it). Indus account balance at start: 1100 credits.
- Recorder: `node tools/record/server.mjs` on 127.0.0.1:8787; audio and manifest in `~/.config/take-a-part/fixtures/`.
- `caffeinate -dims` started detached (Mac mini, on AC).
- Daily passes scheduled into this thread for Dec 26-29 at 11:00 IST.
- Owner answers: keep takeapart.sidkhuntia.in; already registered on Luma; wants social post copy to publish themselves.

## Sources

`uv run tools/fetch_sources.py` writes `sources/`. Hindi uses the "प्रेमचंद की सर्वश्रेष्ठ कहानियां" edition (all 18 pages validated); the "मानसरोवर १" edition was rejected for OCR errors.

## Credit log (estimates; 1 credit = Re 1)

Prices: Bulbul v4 Flash Rs 2/1k chars; STT Rs 0.49/min; transliterate and translate Rs 2/1k chars; sarvam-105b Rs 10/1M in, Rs 25/1M out.
Exact per-call ledger: `~/.config/take-a-part/ledger.jsonl` (the client in `tools/lib/sarvam.mjs` stops at 390). Cache: `~/.config/take-a-part/cache/`.

| Running total | After |
| --- | --- |
| 0.01 | setup test call |
| ~8 | wasted: sarvam-105b reasoning ate max_tokens during casting |
| ~132 | casting, voice audition, 651 line clips, featured-scene word data |
| ~176 | all word data, speech measurement (280 synthetic readings) |
| ~201 | 2,813 word clips |
| ~206 | word meanings regenerated with per-word echo (local ledger) |
| ~300 | after full passes 1-7 and six reviews (Dec 25) |
| + about 14 per full live test pass | STT only, counted by the site's meter, not the local ledger |

Live meter: `curl "https://takeapart.sidkhuntia.in/api/usage?test=$(cat ~/.config/take-a-part/test.key)"` (seconds x 0.49/60 = credits).

## Decisions

- Chat model is `sarvam-105b-conversations` (no reasoning): the reasoning model cost ~7x and returned nothing.
- Word meanings and line translations use 105B with context, not the translate API: mayura and sarvam-translate got literary lines wrong.
- English letters (differs from the brief): spelling rules for both languages (`tools/words/romanize_*.mjs`), not the Transliteration API, which invented spellings (दूकानदार -> "thekandar", ମାଇକିନିଆ -> "Mycenae"). So leaderboard products = TTS, STT, chat.
- Speakers were drafted by 105B, then every unit was reviewed by hand (152/878 drafts were wrong). `tools/cast/verify.mjs` proves the script is verbatim.
- Source typos (पाठ for आठ, बहत-सी, अहमद) are kept: verbatim beats corrected.
- Listening goes browser -> Worker WebSocket -> Sarvam realtime, so the key stays server-side and the Worker meters seconds.
- Acceptance rule (`public/js/follow.js`): 60% of words heard in order; a turn ends quickly only when the last word is heard, else waits 12-15 s; never grade. No keyterms (silence came back as words of the expected line). Numbers in README.
- Caps (`worker/index.js`): 480 s and 150 readings per visitor per day, 5400 s per day, 60000 s ever.
- Visitor IP is only stored hashed.

## Bring your own words (26 Dec)

- Built and deployed: `worker/own.js`, `public/js/own.js`, `public/own.css`, `tools/test/own.mjs`. Hooks into `app.js` are `clipFor`, `story.lookup`, `story.back`, `perform`.
- Speakers on a visitor's page are 105B (keyed labels, temperature 0) plus a code rule for lead-ins to quotations. Prism scored 57/65 to 105B's 60/65, so Prism only screens the page.
- Document AI can return short dialogue lines as a `table` block; `blockText` keeps its rows.

## Status

- [x] Setup: key, access, deploy test, sources, recorder
- [ ] Owner recordings (61 takes; none yet). Synthetic readers stand in; run `node tools/stt/measure.mjs mine` if takes appear, then recheck the rule
- [x] STT measurement and acceptance rule
- [x] Casting and verbatim verification
- [x] Audio and word data generation
- [x] App, Worker, caps: deployed
- [x] Tests: final build 7bb027cb passed two full live runs in a row (passes 11 and 12, 86/86 each, 165 lines, 0 retries)
- [x] Fresh judge review with nothing important: review 8, on build 932d89b4. The build after it (7bb027cb) only takes its minor points (long pauses trimmed from takes, select/summary/Slower styling, skip button threshold, short screens). Reviews 1-7 found waits, double taps, romanization, shifted word meanings, slow readers cut off, lookup losing the reading, long Odia gap: all fixed
- [x] README, demo script (docs/), social posts, feedback draft
- [x] 26 Dec, owner asked for as many languages as possible including English, with 100 credits for all new paid calls: nine short scenes added (bn ta te mr gu kn ml pa en), deployed (efd08c4). One live line per story accepted (11/11). Spent ~37 of 100. No full test passes
- [x] 26 Dec afternoon: own-page and say-then-read features (24cca87) and UI redesign (59c1058) are live; one Hindi and one Odia line accepted on the live site after the redesign. Credits ~52 of the 100. Leaderboard updates sent twice that day, the latest listing 105B, Saaras, Bulbul, Prism, Dictate, Document AI. Still to submit: the owner's post links and demo video
- [x] 26 Dec 13:30 IST: five posts published on the owner's X account at their request and all five submitted to the leaderboard (status ids ...9779, ...5271, ...6672, ...6500, ...1924 on x.com/sidkhuntia_). Next five count from 12 AM IST
- [x] 27 Dec night: 38 books (15 added), drawings for all scenes, explain (Gemma 4) and voice cloning live, demo video at /demo.mp4 (tools/demo/), leaderboard update sent with demo link + Token Factory + Content Studio. Indus balance 691.39 at 21:00 IST before this; re-check before large spends
- [ ] Extras, not built: two readers taking two parts
- [x] Leaderboard "Send update" sent 25 Dec, accepted for review. Post links still to submit when the owner shares them
- [x] HANDOFF.md written, loop stopped. Credits: ~351 of 400 used (Indus balance 748.83)
