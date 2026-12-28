"""Step 1 of making public/songbook: give Chordonomicon's songs their names back.

Chordonomicon lists chords by Spotify ID, without titles. Three openly licensed track lists supply the title,
artist and measured key for some of those IDs, and MusicBrainz, whose editors link recordings to Spotify, the title
and artist of more. MusicBrainz and Wikidata also know the YouTube videos of many songs: those go into videos.json. Run in an empty folder, with about 4 GB free, after: pip install duckdb pyarrow
Then: python tools/complete.py, and node tools/build-songbook.mjs songs.json videos.json complete.json discogs.json
"""
import os
import urllib.request

import duckdb
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

HF = "https://huggingface.co/datasets/"
FILES = {
    "chords.csv": HF + "Musictheory94/Chordonomicon/resolve/main/chordonomicon_v2.csv",  # CC BY-NC 4.0
    "tracks_a.csv": HF + "Exgeds/almost-a-million-spotify-tracks/resolve/main/tracks.csv",  # CC BY 4.0
    "tracks_b.csv": HF + "maharshipandya/spotify-tracks-dataset/resolve/main/dataset.csv",  # BSD
    "tracks_c.csv": HF + "VictorHu0602/spotifymusic_73countries/resolve/main/Top_spotify_songs.csv",  # Apache 2.0
}
FILES["videos.parquet"] = HF + "akbargherbal/youtube-music-hits/resolve/main/data/train-00000-of-00001.parquet"  # from Wikidata, MIT
# MusicBrainz's core data (CC0), as Parquet files.
BRAINZ = {"url": 3, "l_recording_url": 1, "recording": 4, "artist_credit": 1}
for table, count in BRAINZ.items():
    for i in range(count):
        name = f"{table}-{i:05}.parquet"
        FILES[name] = HF + f"tompipe/musicbrainz/resolve/main/data/{table}/{name}"
for name, url in FILES.items():
    if not os.path.exists(name):
        urllib.request.urlretrieve(url, name)



def rows(table, columns, keep):
    """The rows of a MusicBrainz table that `keep` picks from each batch, as one Arrow table."""
    out = []
    for i in range(BRAINZ[table]):
        for batch in pq.ParquetFile(f"{table}-{i:05}.parquet").iter_batches(500_000, columns=columns):
            out.append(batch.filter(keep(batch)))
    return pa.Table.from_batches(out)


TRACK = "open.spotify.com/track/"
VIDEO = r"^https?://((www|music|m)\.)?(youtube\.com/watch\?v=|youtu\.be/)([\w-]{11})"
db = duckdb.connect()
urls = rows("url", ["id", "url"], lambda b: pc.or_(pc.match_substring(b["url"], TRACK), pc.match_substring_regex(b["url"], VIDEO)))
links = rows("l_recording_url", ["entity0", "entity1"], lambda b: pc.is_in(b["entity1"], urls["id"]))
recordings = rows("recording", ["id", "name", "artist_credit", "video"], lambda b: pc.is_in(b["id"], links["entity0"].combine_chunks()))
credits = rows("artist_credit", ["id", "name"], lambda b: pc.is_in(b["id"], recordings["artist_credit"].combine_chunks()))
for name, table in {"urls": urls, "links": links, "recordings": recordings, "credits": credits}.items():
    db.register(name, table)
read = "read_csv('{}', all_varchar=true, ignore_errors=true)"
db.register("hits", pq.read_table("videos.parquet"))
db.sql(f"""
create table chords as select * from {read.format('chords.csv')};
create table tracks as
  select id, arg_min(title, list) title, arg_min(artist, list) artist, max(popularity) popularity, arg_min(key, list) key, arg_min(mode, list) mode, arg_min(tempo, list) tempo, arg_min(meter, list) meter, true listed from (
    select track_id id, name title, track_artists artist, try_cast(popularity as double) popularity, try_cast(key as double)::int key, try_cast(mode as double)::int mode, try_cast(tempo as double) tempo, try_cast(time_signature as double)::int meter, 1 list
      from {read.format('tracks_a.csv')}
    union all
    select track_id, track_name, replace(artists, ';', ', '), try_cast(popularity as double), try_cast(key as double)::int, try_cast(mode as double)::int, try_cast(tempo as double), try_cast(time_signature as double)::int, 2
      from {read.format('tracks_b.csv')}
    union all
    select spotify_id, name, artists, try_cast(popularity as double), try_cast(key as double)::int, try_cast(mode as double)::int, try_cast(tempo as double), try_cast(time_signature as double)::int, 3
      from {read.format('tracks_c.csv')})
  where title is not null group by id;
-- MusicBrainz only names what the lists don't have, since it knows neither the key nor how popular a song is.
insert into tracks
  select substr(split_part(url, '{TRACK}', 2), 1, 22) track, any_value(recordings.name), any_value(credits.name), null, null, null, null, null, false
  from urls join links on links.entity1 = urls.id join recordings on recordings.id = links.entity0 join credits on credits.id = recordings.artist_credit
  where url like '%{TRACK}%' group by track having track not in (select id from tracks where id is not null);
-- Some tracks came without an artist. Other songs by the same artist ID supply the name, those from the lists first.
create table acts as
  select spotify_artist_id id, coalesce(mode(artist) filter (where listed), mode(artist)) artist from tracks join chords on tracks.id = spotify_song_id
  where artist is not null and artist not like '%, %' group by 1;
copy (
  select title, coalesce(tracks.artist, acts.artist) artist, coalesce(popularity, 0) popularity, key, mode, round(tempo, 1) tempo, meter, chords
  from tracks join chords on tracks.id = spotify_song_id left join acts on acts.id = spotify_artist_id
  where coalesce(tracks.artist, acts.artist) is not null
  order by popularity desc, title, artist, chords
) to 'songs.json' (format json);

-- `rank` says how well a video suits a song. Plain links are mostly the recording itself and play on other sites most often (in a test about 8 in 10,
-- against 4 to 6 in 10 for the rest). Music videos can have an intro or be from a concert.
copy (
  select recordings.name title, credits.name artist, regexp_extract(url, '{VIDEO}', 4) video, case when recordings.video then 3 when url like '%music.youtube%' then 1 else 0 end rank
  from urls join links on links.entity1 = urls.id join recordings on recordings.id = links.entity0 join credits on credits.id = recordings.artist_credit
  where url not like '%{TRACK}%'
  union all
  select itemLabel, performerLabel, youtubeId, 2 from hits where itemLabel is not null and performerLabel is not null
  order by rank, video, title, artist
) to 'videos.json' (format json);
""")
