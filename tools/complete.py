"""Makes complete.json: songs whose chords, words and video are known to go together. Run after songbook.py, in the same folder.

Chords: music researchers wrote down each chord with the moment it is played (McGill Billboard and three smaller collections, gathered in ChoCo).
Words: LRCLIB, only from a recording as long as the researchers' (within 3 seconds), and only when they are sung where the researchers heard a voice.
Videos: MusicBrainz, Wikidata and Discogs (CC0), only when as long as the recording (within 4 seconds). tools/plays.cjs tries which of them play
on other sites. That needs the network and some minutes: run this, then plays.cjs, and repeat until nothing is left to try.
Needs a clone of https://github.com/smashub/choco (CC BY 4.0) in ./choco. The lyrics themselves are not kept, only their number on LRCLIB.
"""
import collections, concurrent.futures, csv, glob, json, os, pickle, re, statistics, subprocess, unicodedata, urllib.parse, urllib.request

import pyarrow.parquet as pq

LYRICS, VIDEO = 3, 4  # seconds that lengths may differ
BY = {"billboard": "McGill Billboard", "isophonics": "Isophonics", "robbie-williams": "the Robbie Williams dataset", "uspop2002": "the uspop2002 dataset"}


def bare(s): return re.sub(r"[^\w]", "", unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower())
def act(a): return bare(re.sub(r"^the\s+", "", re.split(r",|;| feat| ft\.?|&| and the | with | vs", a.lower())[0]))[:18]
def key(title, artist): return bare(re.sub(r"[\(\[].*?[\)\]]", "", title)) + "|" + act(artist)


# ---------- Chords ----------
def salami(path):
    """What a Billboard file adds: { meter, beats, voice }, with `voice` the stretches that are sung."""
    text = open(path).read()
    top, low = map(int, re.search(r"# metre: (\d+)/(\d+)", text).groups())
    rows = [l.split("\t", 1) for l in text.split("\n") if re.match(r"^[\d.e-]+\t", l)]
    beats, voice, on, even, meter = [], [], None, True, top
    for i, (t, x) in enumerate(rows[:-1]):
        t, end, bars = float(t), float(rows[i + 1][0]), re.findall(r"\|([^|]*)(?=\|)", x)
        sizes = []
        for b in bars:
            m = re.search(r"\((\d+)/(\d+)\)", b)
            sizes.append(int(m[1]) if m else top)
            even = even and not m
        n = 0
        for size in sizes:
            beats += [t + (end - t) * (n + k) / sum(sizes) for k in range(size)]
            n += size
        if on is None and re.search(r"\((voice|vocal)", x): on = t
        if on is not None and re.search(r"(voices?|vocals?)\)", x): voice.append((on, end)); on = None
    if on is not None: voice.append((on, float(rows[-1][0])))
    return {"meter": meter, "beats": beats, "even": even and "# metre" not in text.split("\n\n", 1)[-1], "voice": voice, "eighths": low == 8}


def annotated():
    songs = collections.defaultdict(list)
    for name in BY:
        root = f"choco/partitions/{name}/{name}" if os.path.isdir(f"choco/partitions/{name}/{name}/choco") else f"choco/partitions/{name}"
        ids = {r["id"]: r["billboard_id"] for r in csv.DictReader(open(f"{root}/choco/meta.csv"))} if name == "billboard" else {}
        for f in sorted(glob.glob(f"{root}/choco/jams/*.jams")):
            d = json.load(open(f))
            about, of = d["file_metadata"], lambda kind: [x for a in d["annotations"] if a["namespace"] == kind for x in a["data"]]
            title, artist = about["title"], " & ".join(d["sandbox"]["performers"])
            if (title, artist) == ("Gordon Lightfoot", "Beautiful"): title, artist = artist, title
            chords = []
            for x in of("chord"):
                v = "N" if x["value"] == "X" else x["value"]
                if chords and chords[-1][1] == v: continue
                chords.append([round(x["time"], 2), v])
            s = {"title": title.replace("_", " "), "artist": artist, "by": BY[name], "duration": round(about["duration"], 2), "chords": chords, "meter": None, "beats": [], "even": False, "voice": [], "eighths": False}
            if ids: s |= salami(f"{root}/raw/original/{ids[os.path.basename(f)[:-5]]}/salami_chords.txt")
            beats = [(x["time"], x["value"]) for x in of("beat") if x["value"] == x["value"] and x["value"]]
            if beats:
                first = next((i for i, b in enumerate(beats) if b[1] == 1), 0)
                counts = collections.Counter(int(b[1]) for b in beats)
                s |= {"beats": [b[0] for b in beats[first:]], "meter": max(k for k, n in counts.items() if n > 0.6 * counts[1])}
                s["even"] = all(int(b[1]) == i % s["meter"] + 1 for i, b in enumerate(beats[first:]))
            s["voice"] = s["voice"] or [(x["time"], x["time"] + x["duration"]) for x in of("segment_open") if not re.search("silence|intro|instrumental|solo|break|outro", x["value"])]
            songs[key(title, artist)].append(s)
    return songs


# ---------- Words ----------
def look(song):
    name = re.sub(r"\(.*?\)", "", song["title"]).strip() or song["title"]
    ask = urllib.parse.urlencode({"track_name": name, "artist_name": re.split(r" featuring | feat|,", song["artist"], flags=re.I)[0]})
    for _ in range(3):
        try:
            r = json.load(urllib.request.urlopen("https://lrclib.net/api/search?" + ask, timeout=20))
            return [{"id": x["id"], "title": x["trackName"], "artist": x["artistName"], "duration": x["duration"] or 0, "synced": x["syncedLyrics"]} for x in r if x["syncedLyrics"]]
        except OSError: pass
    return None


def times(text): return [60 * int(m) + float(s) for m, s in re.findall(r"^\[(\d+):(\d+(?:\.\d+)?)\][^\S\n]*\S", text, re.M)]
def steady(t): return len(t) > 1 and sum(b - a < 0.6 for a, b in zip(t, t[1:])) <= 0.15 * len(t)
def sung(t, voice): return sum(any(a - 1 <= x <= b + 1 for a, b in voice) for x in t) / len(t)
def near(a, b): return statistics.median(min(abs(x - y) for y in b) for x in a) < 0.7


def words(song, found):
    """The best timed lyrics for this recording, or None. Where nobody noted the singing, two people's timings have to agree."""
    fits = [(x, times(x["synced"])) for x in found if abs(x["duration"] - song["duration"]) <= LYRICS]
    fits = [(x, t) for x, t in fits if steady(t) and t[-1] < song["duration"] and (not song["voice"] or sung(t, song["voice"]) >= 0.8)]
    ranked = []
    for x, t in fits:
        same = sum(near(t, u) and near(u, t) for y, u in fits if y is not x)
        if same or song["voice"]: ranked.append((-min(same, 3), abs(x["duration"] - song["duration"]), x["id"], x))
    return min(ranked, key=lambda r: r[:3])[3] if ranked else None


# ---------- Videos ----------
OTHER = re.compile(r"\b(live|remix|rmx|cover|karaoke|instrumental|demo|unplugged|sessions?|acoustic|mix|edit|reaction|tutorial|lesson|concert|tour|rehearsal|8d|slowed|nightcore|extended|12\"|12 inch|dub|version|top of the pops|totp|soul train|medley|full album|festival|tv|show|bbc|performs?|solo|backing|a ?cappella|parody|alternate|outtake|en vivo|ao vivo|en directo)\b", re.I)
def plainly(s): return re.split(r"\s[-–—|]\s|\s(?:ft|feat)\.?\s|\s(?:official|lyrics?|hq|hd|19\d\d|20\d\d|original|audio|stereo|video)\b", s, flags=re.I)[0].strip(" \"'")


def channels(ids):
    """Who put each video up, which YouTube tells anyone who shows a link to it. Kept in channels.json."""
    seen = json.load(open("channels.json")) if os.path.exists("channels.json") else {}
    def one(v):
        try: return v, json.load(urllib.request.urlopen(f"https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v={v}", timeout=20))["author_name"]
        except (OSError, ValueError, KeyError): return v, ""
    with concurrent.futures.ThreadPoolExecutor(4) as pool: seen |= dict(pool.map(one, [v for v in ids if v not in seen]))
    json.dump(seen, open("channels.json", "w"))
    return seen


def discogs(wanted):
    """{ name: [(video, seconds, times listed, title)] } from Discogs, whose editors link releases to videos."""
    HF, need = "https://huggingface.co/datasets/tompipe/discogs/resolve/main/data/", ["masters/artists/artists-00000", "masters/videos/videos-00000", "masters/videos/videos-00001", "releases/videos/videos-00000", "releases/videos/videos-00001", "releases/videos/videos-00002"]
    for n in need:
        if not os.path.exists(n.replace("/", "_")): urllib.request.urlretrieve(HF + n + ".parquet", n.replace("/", "_"))
    artists, videos = {}, {}
    t = pq.read_table(need[0].replace("/", "_"), columns=["master_id", "name"])
    for m, a in zip(*[t[c].to_pylist() for c in t.schema.names]): artists.setdefault(m, re.sub(r" \(\d+\)$", "", a or ""))
    for n in need[1:]:
        whose = "master_id" if n.startswith("m") else "release_id"
        for b in pq.ParquetFile(n.replace("/", "_")).iter_batches(400_000, columns=[whose, "title", "duration", "src"]):
            for i, title, seconds, src in zip(*[b[c].to_pylist() for c in (whose, "title", "duration", "src")]):
                if not src or not title: continue
                v = videos.setdefault(src[-11:], [title, seconds or 0, 0, ""])
                v[2] += 1
                if whose == "master_id": v[3] = v[3] or artists.get(i, "")
    out = collections.defaultdict(list)
    for video, (title, seconds, n, artist) in videos.items():
        p, names = re.split(r"\s+[-–—:|~]+\s+|\s*[-–—]\s+|\s+\"", title, maxsplit=1), set()
        if len(p) == 2: names = {key(plainly(p[1]), p[0]), key(plainly(p[0]), plainly(p[1]))} | ({key(plainly(p[1]), artist)} if artist else set())
        elif artist: names = {key(plainly(p[0]), artist)}
        for k in names & wanted: out[k].append((video, seconds, n, title))
    return dict(out)


if __name__ == "__main__":
    songs = annotated()
    chart = [json.loads(l) for l in open("songs.json")]
    named = {}
    for r in chart: named.setdefault(key(r["title"], r["artist"]), (r["title"], r["artist"]))

    if not os.path.exists("lyrics.json"):
        with concurrent.futures.ThreadPoolExecutor(6) as pool: json.dump(dict(zip(songs, pool.map(lambda k: look(songs[k][0]), songs))), open("lyrics.json", "w"))
    if not os.path.exists("discogs.pkl"): pickle.dump(discogs(set(songs) | set(named)), open("discogs.pkl", "wb"))
    lyrics, listed = json.load(open("lyrics.json")), pickle.load(open("discogs.pkl", "rb"))
    plays = json.load(open("plays.json")) if os.path.exists("plays.json") else {}  # id: seconds, below 0 when it was refused in some tries, 0 when in all
    known = collections.defaultdict(list)
    for r in map(json.loads, open("videos.json")): known[key(r["title"], r["artist"])].append(r["video"])

    by = channels([v for v, t in plays.items() if t])
    def rank(v, artist):
        """The act's own channel first. Channels of covers and karaoke are left out, since a cover can be as long as the song."""
        who = by.get(v, "")
        return 9 if re.search(r"acoustic|cover|remix|edits|karaoke|instrumental|tribute|piano|guitar", who, re.I) and act(artist) not in bare(who) else 0 if act(artist) and act(artist) in bare(who) or re.search("vevo", who, re.I) else 1
    out, ask, count = [], [], collections.Counter()
    for k, versions in songs.items():
        count["songs"] += 1
        best = None
        for s in versions:
            w = words(s, lyrics.get(k) or [])
            if w: best = (s, w); break
        if not best: continue
        s, w = best
        count["words"] += 1
        off = {v: abs(t - s["duration"]) - min(1, n / 10) for v, t, n, title in listed.get(k, []) if abs(t - s["duration"]) <= VIDEO and (not OTHER.search(title) or OTHER.search(s["title"]))}
        for v in known[k]:
            if v not in off and v in plays and plays[v] and abs(abs(plays[v]) - s["duration"]) <= VIDEO: off[v] = abs(abs(plays[v]) - s["duration"])
            elif v not in plays: ask.append(v)
        ranked = [v for v in sorted(off, key=off.get) if not (v in plays and (not plays[v] or abs(abs(plays[v]) - s["duration"]) > VIDEO))]
        works = sorted((v for v in ranked if plays.get(v, 0) > 0 and rank(v, s["artist"]) < 9), key=lambda v: rank(v, s["artist"]))
        if len(works) < 2: ask += [v for v in ranked if v not in plays][:3]
        count["video"] += bool(works)
        title, artist = named.get(k) or collections.Counter((x["title"], x["artist"]) for x in lyrics[k] if key(x["title"], x["artist"]) == k).most_common(1)[0][0] if k in named or any(key(x["title"], x["artist"]) == k for x in lyrics[k]) else (s["title"], s["artist"])
        out.append({"title": re.sub(r"\s*[\(\[-]+\s*(\d{4}\s*)?(remaster|mono|stereo).*$", "", title, flags=re.I), "artist": artist, "words": w["id"], "videos": (works + [v for v in ranked if v not in works and rank(v, s["artist"]) < 9])[:4], "plays": bool(works), "sung": bool(s["voice"]), **{f: s[f] for f in ("by", "duration", "chords", "meter", "even", "eighths")}, "beats": [round(b, 2) for b in s["beats"]]})
    with open("complete.json", "w") as f: f.writelines(json.dumps(x, ensure_ascii=False) + "\n" for x in out)
    json.dump(sorted(set(ask)), open("ask.json", "w"))
    # For the other songs of the database, whose recording nobody knows, the videos that Discogs lists most often.
    with open("discogs.json", "w") as f:
        for k, (title, artist) in named.items():
            good = sorted((v for v in listed.get(k, []) if 90 < v[1] < 600 and (not OTHER.search(v[3]) or OTHER.search(title))), key=lambda v: -v[2])
            f.writelines(json.dumps({"title": title, "artist": artist, "video": v[0]}, ensure_ascii=False) + "\n" for v in good[:3])
    print(dict(count), len(set(ask)), "videos to try with plays.cjs")
