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
    # The library shelf (content/scenes.json "library": true): short scenes voiced on first listen.
    # "mode": "p" reads paragraph by paragraph, because these scan pages wrap lines inside a paragraph.
    "panch": {
        "lang": "hi", "site": "hi.wikisource.org", "page": "प्रेम-द्वादशी/११ पंच परमेश्वर", "mode": "p",
        "author": "Premchand (1880-1936)", "note": "Khala asks Algu to speak in the panchayat. Scan pages are proofread on Wikisource.",
        "start": 'चारों ओर से घूम-घामकर', "end": 'ख़ाला—बेटा, क्या बिगाड़ के डर से ईमान की बात न कहोगे?',
    },
    "bade": {
        "lang": "hi", "site": "hi.wikisource.org", "page": "प्रेम-द्वादशी/५ बड़े घर की बेटी", "mode": "p",
        "author": "Premchand (1880-1936)", "note": "The quarrel over the ghee. Scan pages are proofread on Wikisource.",
        "start": 'एक दिन दोपहर के समय लालबिहारी', "end": 'आज इसका मज़ा चखाते।',
    },
    "bail": {
        "lang": "hi", "site": "hi.wikisource.org", "page": "प्रेमचंद की सर्वश्रेष्ठ कहानियां/दो बैलों की कथा", "mode": "p",
        "author": "Premchand (1880-1936)", "note": "Heera and Moti talk as Gaya comes after them.",
        "start": 'हीरा ने मूक भाषा में कहा', "end": 'मोती दिल में ऐंठकर रह गया।',
    },
    "patent": {
        "lang": "or", "site": "or.wikisource.org", "page": "ଗଳ୍ପସ୍ଵଳ୍ପ/ପେଟେଣ୍ଟ ମେଡିସିନ", "mode": "p",
        "author": "Fakir Mohan Senapati (1843-1918)", "note": "A husband has a new complaint. Typed transcription.",
        "start": 'ଘର ଭିତରକୁ ଆସି ଖୁବ୍', "end": 'ପୁରୁଣା ଫିସାଦଟାଏ ବାହାରିଲାଣି?',
    },
    "kabuli": {
        "lang": "bn", "site": "bn.wikisource.org", "page": "গল্পগুচ্ছ (প্রথম খণ্ড)/কাবুলিওয়ালা", "mode": "p",
        "author": "Rabindranath Tagore (1861-1941)", "note": "The opening: Mini and her father.",
        "start": 'সকালবেলায় আমার নভেলের', "end": 'আমার এখন কাজ আছে।”',
    },
    "ponni": {
        "lang": "ta", "site": "ta.wikisource.org", "page": "பொன்னியின் செல்வன்/புது வெள்ளம்/ஆழ்வார்க்கடியான் நம்பி", "mode": "p",
        "author": "Kalki R. Krishnamurthy (1899-1954)", "note": "The quarrel over which god is greater. Kalki's works are in the public domain.",
        "start": 'சைவர் சொன்னார்:', "end": 'ஞானத்துக்கு மேலே ஞாஸம் என்று ஒன்று இருக்கிறது.',
    },
    "kanya": {
        "lang": "te", "site": "te.wikisource.org", "page": "కన్యాశుల్కము/ప్రథమాంకము",
        "author": "Gurajada Apparao (1862-1915)", "note": "Act one of the play: Venkatesam has failed his exam.",
        "start": 'వెంక:\nయిక మీర్నాతో', "end": 'నీ మాష్టరుకుందీ?',
    },
    "oz": {
        "lang": "en", "site": "en.wikisource.org", "page": "The Wonderful Wizard of Oz/Chapter 3", "mode": "p",
        "author": "L. Frank Baum (1856-1919)", "note": "Dorothy meets the Scarecrow.",
        "start": '"Good day," said the Scarecrow', "end": 'than you are now."',
    },
    "magi": {
        "lang": "en", "site": "en.wikisource.org", "page": "The Four Million/The Gift of the Magi", "mode": "p",
        "author": "O. Henry (1862-1910)", "note": "Jim comes home.",
        "start": '“Jim, darling,” she cried', "end": 'Shall I put the chops on, Jim?”',
    },
    # For the Kids shelf, in the languages that had nothing fit for a child.
    "katha": {
        "lang": "or", "site": "or.wikisource.org", "page": "କଥାଲହରୀ/କଥାର ଲଥା", "mode": "blocks",
        "author": "Madhusudan Rao (1853-1912)", "note": "A question-and-answer chain told before a tale, from Kathalahari. Stops before a line with a crude word.",
        "start": 'କଥାଟିଏ କ\u200cହୁଁ', "end": 'ରାଜାଙ୍କ ହାତୀ ।',
    },
    "nagara": {
        "lang": "kn", "site": "kn.wikisource.org", "page": "ನಾಗರಹಾವೆ ಹಾವೊಳು ಹೂವೆ!", "mode": "blocks",
        "author": "Panje Mangesha Rao (1874-1937)", "note": "The children's song to a snake. Typed transcription.",
        "start": 'ನಾಗರಹಾವೆ!', "end": 'ಪೋ ಪೋ ಪೋ ಪೋ ಪೋ ಪೋ ಪೋ ಪೋ',
    },
    "balika": {
        "lang": "te", "site": "te.wikisource.org", "page": "టాల్ స్టాయి కథలు/బాలికల కున్నపాటి బుద్ధి మనుషులకి లేందే!", "mode": "blocks",
        "author": "Leo Tolstoy (1828-1910), in Telugu by Bhamidipati Kameswararao (1897-1958)", "note": "Two girls and a muddy puddle, from the 1957 book; the one proofread scan page that is whole.",
        "licence": "Tolstoy's story and this 1957 Telugu version are in the public domain; transcription from Wikisource, CC BY-SA 4.0.",
        "fixes": [["అంతకంటె మరి లోతు\nరాదు", "అంతకంటె మరి లోతు రాదు"]],  # a sentence broken across a page
        "start": "కాని, పెద్దపిల్ల మందలిస్తూ", "end": "చేసింది మలాషా ! ' అంది.",
    },
    # more books (27 Dec): ranges picked by paragraph number, so no story text was typed
    "gulli": {"lang": "hi", "site": "hi.wikisource.org", "page": "प्रेमचंद की सर्वश्रेष्ठ कहानियां/गुल्ली-डण्डा", "mode": "p", "author": "Premchand (1880-1936)", "note": "Two men who played gilli-danda as boys meet again.", "start": "'अब कभी गुल्", "end": "ा-वह लड़कपन था सरकार, उसकी याद न दिलायो।"},
    "namak": {"lang": "hi", "site": "hi.wikisource.org", "page": "सप्तसरोज/नमक का दारोगा", "mode": "p", "author": "Premchand (1880-1936)", "note": "The bribe at the salt check post.", "start": "वंशीधर रुखाई", "end": "ाख भी मुझे सच्चे मार्ग से नहीं हटा सकते।"},
    "mantra": {"lang": "or", "site": "or.wikisource.org", "page": "ଗଳ୍ପସ୍ଵଳ୍ପ/ଗାରୁଡ଼ି ମନ୍ତ୍ର", "mode": "p", "author": "Fakir Mohan Senapati (1843-1918)", "note": "A grandfather brings news of a wedding. Typed transcription.", "start": "ତହିଁ ଆରଦିନ ସ", "end": "ଜୋକ ମୁହ୍ଁରେ ଲୁଣ ଦେଲା ପରି ତୁନି ହୋଇ ବସିଲେ।"},
    "raja": {"lang": "bn", "site": "bn.wikisource.org", "page": "টুনটুনির বই/টুনটুনি আর রাজার কথা", "mode": "p", "author": "Upendrakishore Ray Chowdhury (1863-1915)", "note": "The tailorbird who found a coin. Stops before the queens are punished.", "start": "রাজার বাগানে", "end": "বড় মজা, বড় মজা, রাজা খেলেন ব্যাঙ ভাজা!", "fixes": [["\nটুনটুনি টাকা নিয়ে বাসায় রাখল। [পৃষ্ঠা ১২", ""], ["\nটুনটুনি ফসকে গিয়ে উড়ে পালাল। [পৃষ্ঠা ১৪", ""]]},
    "post": {"lang": "bn", "site": "bn.wikisource.org", "page": "গল্পগুচ্ছ (প্রথম খণ্ড)/পোস্ট্‌মাস্টার", "mode": "p", "author": "Rabindranath Tagore (1861-1941)", "note": "The postmaster tells Ratan he is leaving.", "start": "পোস্ট্‌মাস্টার বলিলেন, “র", "end": "হা বালিকাকে বুঝানো আবশ্যক বোধ করিলেন না।"},
    "rushi": {"lang": "te", "site": "te.wikisource.org", "page": "టాల్ స్టాయి కథలు/ముగ్గురు ఋషులు", "mode": "p", "author": "Leo Tolstoy (1828-1910), in Telugu by Bhamidipati Kameswararao (1897-1958)", "note": "A fisherman describes three hermits to a priest.", "start": "మతగురువు. 'ఎ", "end": "చేసి మందస్మితం చేశాడు - అని నివేదించాడు.", "licence": "Tolstoy's story and this Telugu version are in the public domain; transcription from Wikisource, CC BY-SA 4.0."},
    "land": {"lang": "pa", "site": "pa.wikisource.org", "page": "ਚੰਬੇ ਦੀਆਂ ਕਲੀਆਂ/ਇਕ ਆਦਮੀ ਨੂੰ ਕਿੰਨੀ ਭੋਇੰ ਲੋੜੀਏ?", "mode": "p", "author": "Leo Tolstoy (1828-1910), in Punjabi by Abhai Singh", "note": "Two sisters argue over town and village life, from the 1933 book.", "start": "ਛੋਟੀ ਭੈਣ ਨੂੰ ਰ", "end": " ਰੁੜ੍ਹ ਜਾਵੇ। ਸ਼ਹਿਰੀਏ ਇਉਂ ਬਥੇਰੇ ਕਰਦੇ ਹਨ।\"", "licence": "Tolstoy's story is in the public domain; this 1933 Punjabi version is hosted by Wikisource, CC BY-SA 4.0."},
    "hare": {"lang": "ml", "site": "ml.wikisource.org", "page": "ഈസോപ്പ് കഥകൾ/ആമയും മുയലും", "mode": "p", "author": "Aesop, in Malayalam by Wikisource contributors", "note": "A wiki translation.", "start": "മൃഗങ്ങളെല്ലാ", "end": "ോഴേക്കും ആമ മത്സരം ജയിച്ചുകഴിഞ്ഞിരുന്നു.", "licence": "Fable in the public domain; Malayalam translation from Wikisource, CC BY-SA 4.0."},
    "lion": {"lang": "ml", "site": "ml.wikisource.org", "page": "ഈസോപ്പ് കഥകൾ/എലിയും സിംഹവും", "mode": "p", "author": "Aesop, in Malayalam by Wikisource contributors", "note": "A wiki translation.", "start": "ഉറങ്ങിക്കൊണ്", "end": "ൻ നിസ്സാരനായ എനിക്ക് സാധിച്ചിരിക്കുന്നു.", "licence": "Fable in the public domain; Malayalam translation from Wikisource, CC BY-SA 4.0."},
    "horn": {"lang": "ta", "site": "ta.wikisource.org", "page": "பாரதியார் கதைகள்/குதிரைக் கொம்பு", "mode": "p", "author": "Subramania Bharati (1882-1921)", "note": "Why has a horse no horns?", "start": "சிந்து தேசத்", "end": "வருஷத்தில் முப்பத்தொன்பது மழை பெய்தது."},
    "dedki": {"lang": "gu", "site": "gu.wikisource.org", "page": "એક દેડકી", "mode": "p", "author": "Gijubhai Badheka (1885-1939)", "note": "A newly married frog meets an elephant.", "start": "એક દેડકી હતી", "end": " આવો, ગોરાંદે પાતળાં ! હાથી જખ મારે છે.'"},
    "wasp": {"lang": "mr", "site": "mr.wikisource.org", "page": "मराठी दुसरें पुस्तक (बालबोध)", "mode": "p", "author": "Vernacular Text Books Revision Committee, Bombay (1907)", "note": "The wasp asks the bee why people like her, from a 1907 school reader.", "start": "एके दिवशी एक", "end": "ोगी पडलों, तरच ते आपणांवर प्रेम करितात.”", "licence": "Public domain (published 1907); transcription from Wikisource, CC BY-SA 4.0."},
    "giant": {"lang": "en", "site": "en.wikisource.org", "page": "The Happy Prince and Other Tales/The Selfish Giant", "mode": "p", "author": "Oscar Wilde (1854-1900)", "note": "The Giant comes home.", "start": "One day the ", "end": " there will be a change in the weather.\""},
    "pride": {"lang": "en", "site": "en.wikisource.org", "page": "Pride and Prejudice/Chapter 1", "mode": "p", "author": "Jane Austen (1775-1817)", "note": "Mr and Mrs Bennet hear that Netherfield is let.", "start": "\"My dear Mr.", "end": "What a fine thing for our girls!\""},
    "tom": {"lang": "en", "site": "en.wikisource.org", "page": "The Adventures of Tom Sawyer/Chapter II", "mode": "p", "author": "Mark Twain (1835-1910)", "note": "Tom is whitewashing the fence when Ben comes along.", "start": "\"Hi-yi! You ", "end": "\"Say, Tom, let me whitewash a little.\""},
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
    parsed = get(s["site"], {"action": "parse", "page": s["page"], "prop": "text|revid", "redirects": 1,
                             "format": "json", "formatversion": "2"})["parse"]
    soup = BeautifulSoup(parsed["text"], "html.parser")
    for tag in soup.select("style,script,.ws-noexport,.pagenum,sup.reference,.mw-editsection,.ws-header,#headertemplate"):
        tag.decompose()
    mode = s.get("mode", "blocks" if "start" in s else "p")
    if mode == "blocks":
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
