# /// script
# dependencies = ["beautifulsoup4"]
# ///
"""Download the story texts from Wikisource and record exactly where they came from.

Run: uv run tools/fetch_sources.py [id ...]
Writes sources/<id>.txt (one paragraph per line) and sources/sources.json.
Story text is never typed by hand: everything the app performs is cut from these files.
"""
import datetime, hashlib, json, pathlib, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request

from bs4 import BeautifulSoup

UA = "take-a-part/0.1 (public-domain text fetch)"
OUT = pathlib.Path(__file__).resolve().parent.parent / "sources"
STORIES = {
    "idgah": {
        "lang": "hi", "site": "hi.wikisource.org",
        "page": "प्रेमचंद की सर्वश्रेष्ठ कहानियां/ईदगाह",
        "author": "Premchand (1880-1936)",
        "note": "All 18 transcribed scan pages are marked validated on Wikisource.",
        # A printer's signature mark ("२", a sheet number at the foot of a scan page) leaked into the
        # transcription and splits one sentence in two. It is not part of the story.
        "fixes": [["गर्व और\n२ आत्मानन्द", "गर्व और आत्मानन्द"]],
    },
    "rebati": {
        "lang": "or", "site": "or.wikisource.org",
        "page": "ଗଳ୍ପସ୍ଵଳ୍ପ/ରେବତୀ",
        "author": "Fakir Mohan Senapati (1843-1918)",
        "note": "Typed transcription in the main namespace; no scan proofreading levels.",
    },
    # One short scene per language. "start" and "end" cut an excerpt: the excerpt runs from the
    # first occurrence of "start" to the end of the first "end" after it, verbatim in between.
    "tuntuni": {
        "lang": "bn", "site": "bn.wikisource.org", "page": "টুনটুনির বই/টুনটুনি আর বিড়ালের কথা",
        "author": "Upendrakishore Ray Chowdhury (1863-1915)", "note": "Transcribed from a scanned 1964 printing.",
        "start": 'গৃহস্থের ঘরের পিছনে', "end": 'নাকাল হয়ে ঘরে ফিরল।',
        # two picture captions (one with its page marker) repeat a line of the story
        "fixes": [["\n‘প্রণাম হই মহারানী!’ [ পৃষ্ঠা ২", ""], ["\n‘দূর হ, লক্ষীছাড়ী বিড়ালনী!’\nদুষ্টু", "\nদুষ্টু"]],
    },
    "kagdo": {
        "lang": "gu", "site": "gu.wikisource.org", "page": "આનંદી કાગડો",
        "author": "Gijubhai Badheka (1885-1939)", "note": "Typed transcription.",
        "start": 'એક કાગડો હતો.', "end": 'કાગડાને ઉડાડી મૂક્યો.',
    },
    "kavi": {
        "lang": "ta", "site": "ta.wikisource.org", "page": "பாரதியார் கதைகள்/கவிராயனும் கொல்லனும்",
        "author": "Subramania Bharati (1882-1921)", "note": "Transcribed from a scanned edition.",
        "start": 'ஐரோப்பாவிலே', "end": 'சொல்லிவிட்டுப் போனார்.',
    },
    "diddubatu": {
        "lang": "te", "site": "te.wikisource.org", "page": "దిద్దుబాటు",
        "author": "Gurajada Apparao (1862-1915)", "note": "The opening of the story, first published 1910.",
        "start": '“మీ అమ్మేదిరా?”', "end": 'దానిని చదువసాగెను.',
    },
    "wolf": {
        "lang": "ml", "site": "ml.wikisource.org", "page": "ഈസോപ്പ് കഥകൾ/ചെന്നായും ആട്ടിൻ കുട്ടിയും",
        "author": "Aesop, in Malayalam by Wikisource contributors", "note": "A wiki translation of G. F. Townsend's English.",
        "licence": "Fable in the public domain; Malayalam translation from Wikisource, CC BY-SA 4.0.",
        "start": 'കൂട്ടം തെറ്റി', "end": 'ന്യായങ്ങളുണ്ടാവും',
    },
    "sakhar": {
        "lang": "mr", "site": "mr.wikisource.org", "page": "मराठी दुसरें पुस्तक (बालबोध)",
        "author": "Vernacular Text Books Revision Committee, Bombay (1907)", "note": "Lesson 29 of a 1907 school reader.",
        "licence": "Public domain (published 1907); transcription from Wikisource, CC BY-SA 4.0.",
        "start": 'एके दिवशी साखर', "end": 'जास्त चाहतील!"',
    },
    "koti": {
        "lang": "kn", "site": "kn.wikisource.org", "page": "ಕೋಟಿ ಚೆನ್ನಯ",
        "author": "Panje Mangesha Rao (1874-1937)", "note": "A dialogue from the 1924 book.",
        "start": 'ಚೆನ್ನಯ- “ಕಥೆ ಕೇಳೋಣ”', "end": 'ಹಡೆದಳಂತೆ.”',
        # a word broken by the hyphen at the end of a printed line
        "fixes": [["ಕೇಳಿ\nದ್ದೇನೆ", "ಕೇಳಿದ್ದೇನೆ"]],
    },
    "sawal": {
        "lang": "pa", "site": "pa.wikisource.org", "page": "ਚੰਬੇ ਦੀਆਂ ਕਲੀਆਂ/ਤਿੰਨ ਸਵਾਲ",
        "author": "Leo Tolstoy (1828-1910), in Punjabi by Abhai Singh", "note": "The king at the hermit's hut, from the 1933 book.",
        "licence": "Tolstoy's story is in the public domain; this 1933 Punjabi version is hosted by Wikisource, CC BY-SA 4.0.",
        "start": 'ਜਦ ਰਾਜਾ ਆਇਆ ਤਾਂ', "end": 'ਵੇਖੀਏ ਇਸ ਵਿਚਾਰੇ ਤੇ ਕੀ ਬਿਪਤਾ ਪਈ ਹੈ।"',
    },
    "teaparty": {
        "lang": "en", "site": "en.wikisource.org", "page": "Alice's Adventures in Wonderland (1866)/Chapter 7",
        "author": "Lewis Carroll (1832-1898)", "note": "The opening of the chapter, from the 1866 edition.",
        "start": 'There was a table set out', "end": '\'I sleep when I breathe\'!"',
    },
}


def get(site, params):
    url = f"https://{site}/w/api.php?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(6):  # Wikimedia answers 429 when asked too quickly
        time.sleep(3)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(int(e.headers.get("retry-after") or 0) or 20 * (attempt + 1))
    sys.exit(f"{site}: rate limited")


wanted = sys.argv[1:] or list(STORIES)
meta = json.loads((OUT / "sources.json").read_text(encoding="utf-8"))
for sid in wanted:
    s = STORIES[sid]
    parsed = get(s["site"], {"action": "parse", "page": s["page"], "prop": "text|revid",
                             "format": "json", "formatversion": "2"})["parse"]
    soup = BeautifulSoup(parsed["text"], "html.parser")
    for tag in soup.select("style,script,.ws-noexport,.pagenum,sup.reference,.mw-editsection,.ws-header,#headertemplate"):
        tag.decompose()
    if "start" in s:
        # Some of the story can sit outside <p> (seen on the Gujarati page), so read the whole page
        # a block at a time. Picture captions repeat a line of the story and are not part of it.
        for img in soup.select("img"):
            wrap = img.find_parent(["figure", "span", "div"], recursive=True)
            while wrap and wrap.parent and wrap.parent.name in ("figure", "span") :
                wrap = wrap.parent
            if wrap and len(wrap.get_text(strip=True)) < 80:
                wrap.decompose()
        for tag in soup.select("p,div,dd,dt,li,br"):
            tag.insert_before("\n")
            tag.insert_after("\n")
        paras = [re.sub(r"[ \t\u00a0]+", " ", line).strip() for line in soup.get_text().split("\n")]
    else:
        paras = [re.sub(r"[ \t\n\u00a0]+", " ", p.get_text()).strip() for p in soup.select("p")]
    paras = [p for p in paras if p.strip("\u2060\u200b ")]
    # NFC is canonically equivalent (same letters); it only makes matching reliable.
    # U+2060 and U+FEFF are invisible typesetting marks left over from the scans.
    text = unicodedata.normalize("NFC", "\n".join(paras) + "\n")
    text = text.replace("\u2060", "").replace("\ufeff", "")
    for wrong, right in s.get("fixes", []):
        wrong, right = unicodedata.normalize("NFC", wrong), unicodedata.normalize("NFC", right)
        assert text.count(wrong) == 1, f"{sid}: fix no longer applies: {wrong!r}"
        text = text.replace(wrong, right)
    if "start" in s:
        first = text.index(unicodedata.normalize("NFC", s["start"]))
        last = unicodedata.normalize("NFC", s["end"])
        text = text[first:text.index(last, first) + len(last)].strip() + "\n"
    (OUT / f"{sid}.txt").write_text(text, encoding="utf-8")
    meta[sid] = {
        **{k: v for k, v in s.items() if k != "licence"},
        "url": f"https://{s['site']}/wiki/" + urllib.parse.quote(s["page"].replace(" ", "_")),
        "revision": parsed["revid"],
        "retrieved": datetime.date.today().isoformat(),
        "sha256": hashlib.sha256(text.encode()).hexdigest(),
        "licence": s.get("licence", "Public domain (author died more than 60 years ago); transcription from Wikisource, CC BY-SA 4.0."),
    }
    print(sid, len(paras), "paragraphs", len(text), "chars", "rev", parsed["revid"])

(OUT / "sources.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
