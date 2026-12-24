# /// script
# dependencies = ["beautifulsoup4"]
# ///
"""Download the story texts from Wikisource and record exactly where they came from.

Run: uv run tools/fetch_sources.py
Writes sources/<id>.txt (one paragraph per line) and sources/sources.json.
Story text is never typed by hand: everything the app performs is cut from these files.
"""
import datetime, hashlib, json, pathlib, re, unicodedata, urllib.parse, urllib.request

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
}


def get(site, params):
    url = f"https://{site}/w/api.php?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


meta = {}
for sid, s in STORIES.items():
    parsed = get(s["site"], {"action": "parse", "page": s["page"], "prop": "text|revid",
                             "format": "json", "formatversion": "2"})["parse"]
    soup = BeautifulSoup(parsed["text"], "html.parser")
    for tag in soup.select("style,script,.ws-noexport,.pagenum,sup.reference,.mw-editsection,.ws-header,#headertemplate"):
        tag.decompose()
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
    (OUT / f"{sid}.txt").write_text(text, encoding="utf-8")
    meta[sid] = {
        **s,
        "url": f"https://{s['site']}/wiki/" + urllib.parse.quote(s["page"].replace(" ", "_")),
        "revision": parsed["revid"],
        "retrieved": datetime.date.today().isoformat(),
        "sha256": hashlib.sha256(text.encode()).hexdigest(),
        "licence": "Public domain (author died more than 60 years ago); transcription from Wikisource, CC BY-SA 4.0.",
    }
    print(sid, len(paras), "paragraphs", len(text), "chars", "rev", parsed["revid"])

(OUT / "sources.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
