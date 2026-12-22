"""Step 1 of making public/songbook: give Chordonomicon's songs their names back.

Chordonomicon lists chords by Spotify ID, without titles. Two openly licensed track lists supply the title,
artist and measured key for some of those IDs. Run in an empty folder with: pip install duckdb
Then: node tools/build-songbook.mjs songs.json
"""
import os
import urllib.request

import duckdb

HF = "https://huggingface.co/datasets/"
FILES = {
    "chords.csv": HF + "Musictheory94/Chordonomicon/resolve/main/chordonomicon_v2.csv",  # CC BY-NC 4.0
    "tracks_a.csv": HF + "Exgeds/almost-a-million-spotify-tracks/resolve/main/tracks.csv",  # CC BY 4.0
    "tracks_b.csv": HF + "maharshipandya/spotify-tracks-dataset/resolve/main/dataset.csv",  # BSD
}
for name, url in FILES.items():
    if not os.path.exists(name):
        urllib.request.urlretrieve(url, name)

db = duckdb.connect()
read = "read_csv('{}', all_varchar=true, ignore_errors=true)"
db.sql(f"""
create table chords as select * from {read.format('chords.csv')};
create table tracks as
  select id, any_value(title) title, any_value(artist) artist, max(popularity) popularity, any_value(key) key, any_value(mode) mode from (
    select track_id id, name title, track_artists artist, try_cast(popularity as double) popularity, try_cast(key as double)::int key, try_cast(mode as double)::int mode
      from {read.format('tracks_a.csv')}
    union all
    select track_id, track_name, replace(artists, ';', ', '), try_cast(popularity as double), try_cast(key as double)::int, try_cast(mode as double)::int
      from {read.format('tracks_b.csv')})
  where title is not null group by id;
-- Some tracks came without an artist. Other songs by the same artist ID supply the name.
create table acts as
  select spotify_artist_id id, mode(artist) artist from tracks join chords on tracks.id = spotify_song_id
  where artist is not null and artist not like '%, %' group by 1;
copy (
  select title, coalesce(tracks.artist, acts.artist) artist, coalesce(popularity, 0) popularity, key, mode, chords
  from tracks join chords on tracks.id = spotify_song_id left join acts on acts.id = spotify_artist_id
  where coalesce(tracks.artist, acts.artist) is not null
  order by popularity desc, title, artist, chords
) to 'songs.json' (format json);
""")
