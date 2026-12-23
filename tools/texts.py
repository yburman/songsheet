"""Makes public/texts/he.txt: the Hebrew Bible and prayer books that heard words are compared with.

The books come from Sefaria's export and are public domain, CC0 or CC-BY. Passages already seen in an earlier book are
left out, vowel marks too. Run anywhere: python3 tools/texts.py public/texts/he.txt
"""
import html
import json
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

EXPORT = "https://storage.googleapis.com/sefaria-export/"
LIST = "https://storage.googleapis.com/storage/v1/b/sefaria-export/o?"
FOLDERS = ["json/Tanakh/Torah/", "json/Tanakh/Prophets/", "json/Tanakh/Writings/", "json/Liturgy/", "json/Mishnah/Seder Nezikin/Pirkei Avot/"]
FREE = {"Public Domain", "CC-BY", "CC0"}
RUN, AROUND, LONGEST = 5, 6, 400  # words that make a repeat, words kept around a new passage, words on a line

# The traditional prayer after lighting candles, which those books leave out. Wording: Hebrew Wikisource,
# "סדר הדלקת נרות שבת" (the prayer is public domain), in the singular as most prayer books print it.
CANDLES = (
    "יהי רצון מלפניך יהוה אלהי אלהי ישראל שתחונן אותי ואת אישי ואת בני ואת אמי ואת אבי ואת כל קרובי ותתן לנו ולכל ישראל חיים טובים "
    "וארכים ותזכרנו בזכרון טובה וברכה ותפקדנו בפקדת ישועה ורחמים ותשכן שכינתך בינינו וזכני לגדל בנים ובני בנים חכמים ונבונים אוהבי יהוה "
    "יראי אלהים אנשי אמת זרע קדש ביהוה דבקים ומאירים את העולם בתורה ובמעשים טובים ובכל מלאכת עבודת הבורא אנא שמע את תחנתי בזכות שרה "
    "ורבקה רחל ולאה אמותינו והאר נרנו שלא יכבה לעולם ועד והאר פניך ונושעה אמן"
)


def names(folder):
    page = ""
    while True:
        query = {"prefix": folder, "fields": "items(name),nextPageToken", "maxResults": 1000, **({"pageToken": page} if page else {})}
        answer = json.load(urllib.request.urlopen(LIST + urllib.parse.urlencode(query)))
        yield from (item["name"] for item in answer.get("items", []))
        page = answer.get("nextPageToken")
        if not page:
            return


def wanted(name):
    if "/Hebrew/" not in name or name.endswith("merged.json") or re.search(r"Commentary|Targum|Yabbok", name) or "[" in name.split("/")[-1]:
        return False
    return "/Tanakh/" not in name or name.endswith("Tanach with Text Only.json")


def lines(node):
    if isinstance(node, str):
        yield node
    else:
        for part in node.values() if isinstance(node, dict) else node or []:
            yield from lines(part)


def clean(s):
    s = html.unescape(re.sub(r"<(i|sup)\b[^>]*footnote[^>]*>.*?</\1>|<sup.*?</sup>", "", s))
    s = re.sub(r"<br ?/?>|<small>.*?</small>|\{.\}|\([א-ת]{1,3}\)", " ", s)
    s = re.sub(r"<[^>]+>", "", s)  # some tags stand inside a word
    s = re.sub("[־׀|]", " ", s)
    s = re.sub("[\u0591-\u05bd\u05bf-\u05c7\u200c-\u200f\u034f]", "", s)
    return re.sub(r"[^א-ת'׳״\" ]", " ", s).split()


def book(name):
    data = json.load(urllib.request.urlopen(EXPORT + urllib.parse.quote(name)))
    if "/Tanakh/" not in name and data.get("license") not in FREE:
        return None
    return name, data.get("license"), [w.strip('"״') for line in lines(data["text"]) for w in clean(line)]


def fresh(words, seen):
    """The stretches of a book that no earlier book had."""
    words = [w for w in words if re.search("[א-ת]", w)]
    bare = [re.sub("[^א-ת]", "", w) for w in words]
    old = [False] * len(bare)
    for i in range(len(bare) - RUN + 1):
        run = " ".join(bare[i : i + RUN])
        if run in seen:
            old[i : i + RUN] = [True] * RUN
        seen.add(run)
    line = []
    for i, w in enumerate(words):
        if not all(old[max(0, i - AROUND) : i + AROUND + 1]):
            line.append(w)
        if line and (len(line) >= LONGEST or all(old[max(0, i - AROUND) : i + AROUND + 1])):
            yield " ".join(line)
            line = []
    if line:
        yield " ".join(line)


with ThreadPoolExecutor(8) as crew:
    books = [b for b in crew.map(book, [n for f in FOLDERS for n in names(f) if wanted(n)]) if b]
books.sort(key=lambda b: ("/Tanakh/" not in b[0], "Linear" in b[0]))
seen, out = set(), []
for name, license, words in [*books, ("Candle lighting", "Public Domain", CANDLES.split())]:
    if "/Tanakh/" not in name:
        print(license, name)
    out += fresh(words, seen)
with open(sys.argv[1], "w", encoding="utf-8") as f:
    f.write("\n".join(out))
print(len(" ".join(out).split()), "words")
