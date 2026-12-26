# Product feedback draft

For the hackathon's product feedback form. Check it, change anything that isn't how you'd say it, and submit.

**Products used:** Bulbul v4 Flash (TTS), Saaras v4 (realtime speech to text), sarvam-105b-conversations (chat), Document AI (Parse), Sarvam Prism, Dictate. Transliteration and translation were tried and replaced (see 4 and 5).

**What worked well**

- Realtime speech to text in Hindi and Odia: partial words arrive about every 300 ms and the final transcript about 150 ms after the end of speech. That is fast enough to highlight words as someone reads.
- Bulbul v4 Flash is cheap and clear enough to voice two whole short stories with a cast of characters.
- One API key and consistent language codes made the pipeline quick to build.
- Document AI Parse read a Hindi and an Odia page almost letter for letter in under 3 seconds, and tagging running heads and page numbers made them easy to drop.
- Sarvam Prism told private papers from reading matter very cleanly, in about 0.3 s for almost nothing.
- Dictate removed a stutter from spoken Hindi in about 0.6 s.

**What should be better**

1. Keyterms can create words from silence or noise. With the line's words as keyterms, a silent Odia recording came back as ମୁଁ ପାଠ ପଢ଼ିବି, and noise came back as ପାଠ, both words from the expected line. Without keyterms the same recordings gave only a short filler (ହଁ, हाँ).
2. Silence sometimes returns a short word (हाँ) instead of an empty transcript.
3. Odia is `od-IN` for TTS, REST STT and transliteration but `or-IN` for realtime STT. One code everywhere (or accepting both) would avoid a confusing failure.
4. Transliteration invents spellings. Single words: दिल returned "Theil", Odia ମାଇକିନିଆ "Mycenae", କ’ଣ "K'n". Even within whole Hindi lines: दूकानदार returned "thekandar" and पूछा "puchheya". A spelling-faithful mode would help reading and learning apps.
5. Translation of literary Hindi and Odia (mayura, sarvam-translate) often changed the meaning; some outputs invented content. A chat model with story context did much better.
6. `sarvam-105b` reasons by default and can use the entire `max_tokens` without returning an answer. A clearer default or warning would save credits.
7. A word-level timestamp option on TTS would let apps highlight words as a voice reads them.
8. Document AI returned a whole page of short Odia dialogue lines as one `table` block. A hint such as "this is a book page" would help.
9. The docs give two retention periods for Document AI: 45 days (data retention page) and 8 days (`retention_seconds` on the limits page). Apps need one figure to tell their users.
10. A "do not correct what was said" mode for speech to text (or per-word confidence) would make reading-practice products possible. Today a skipped or wrong word is often filled in, especially in Odia (about half of our cases).
11. Realtime speech to text with `endpointing=manual`: if `speech_start` is sent as soon as the session opens and the audio starts about 3 seconds later, no partial transcripts arrive, only the final. Apps that connect early to hide setup time will hit this. Partials after a late first frame, or a note in the docs, would fix it.
