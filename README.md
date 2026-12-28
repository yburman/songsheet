# Lyricord

Add a song and get its chords over the lyrics, with fingerings, a strumming pattern, capo and key changes. All listening happens in the visitor's browser, so there is no processing server to pay for.

## Put it online
GitHub Pages hosts it for free, with no database and no other accounts.

1. On a free GitHub account the repository must be **public** for Pages to work.
2. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Every push to `main` then tests, builds and publishes the site (`.github/workflows/pages.yml`). The first time, you may need to press **Run workflow** in the **Actions** tab.

The address is `https://<your name>.github.io/<repository>/`.

## Good to know
- Songs are saved in each visitor's own browser, and clearing browser data removes them.
- **Keep my songs online** saves them to a private `songsheet-songs` repository on the visitor's own GitHub account, with a key they make for it (`src/data/online.js`). The browser talks to GitHub directly. Each connected device holds the key. Recordings up to 40 MB go there too (`src/data/recordings.js`), and load on another device when their song is first opened.
- An iPhone keeps a Home Screen app's storage apart from Safari's. **Use on the Home Screen** in Safari shows a 12-character code to type under **Bring my songs here** in the Home Screen app. The connection it stands for waits for 12 hours, encrypted, at [ntfy.sh](https://ntfy.sh) (`src/data/code.js`). Copying and pasting works too, also for the songs themselves when there is no online library (`src/data/move.js`, `src/ui/move.js`).
- **Share my songs** puts an encrypted copy of chosen songs in a public `songsheet-shared` repository on the visitor's GitHub account (`src/data/shared.js`). A 10-character key, typed or scanned, finds and opens the copy. It gives no access to the private library. A second GitHub key, only for the public repository, is kept in the private one.
- **Search YouTube** uses the official YouTube Data API with a free key the visitor makes for themselves, kept in their browser, and in their online library if they have one, for their other devices (`src/data/youtube.js`). YouTube forbids keys in public code. A key allows 100 searches a day. Without one, the search opens on YouTube instead.
- **Listen to this video** records the tab's sound while the video plays, with the browser's permission, and discards it after the analysis (`src/ui/listen.js`). It needs Chrome or Edge on a computer. By default the video plays at double speed. Each piece is then heard three ways, the words are settled by vote, and the stretches with doubtful words or chords are played again at normal speed (`src/analysis/agree.js`). For the chords, the sound is slowed down with a phase vocoder (`vocoder.js`) and heard by a network taught for that sound. Browsers lose low notes when they play fast, so about one song in ten turns out too blurred. Those start over at normal speed. Up to about a third of any other song is replayed.
- **Look up the lyrics** asks [LRCLIB](https://lrclib.net), a free site where people write lyrics down, for the song's words (`src/data/lrclib.js`). It is on unless the visitor turns it off, and sends only the title and artist. LRCLIB has no licence from the publishers. The words are only used when they fit the singing. When they come with times, a small Whisper reads along and finds the moment of every word (`src/analysis/singalong.js`, `follow.js`), so no lyrics model has to write them down. Pasted lyrics with time stamps are followed the same way. A song may switch languages on the way: each part is read, or listened to, in its own language. Songs that were saved with only what AI heard are looked up when they are opened, and get the real words if those line up with what was heard (`src/data/realwords.js`).
- **Send** on a song's page copies its chart to another device as a scannable code or a link. The song is packed into the part of the address after `#`, which browsers never send to the host. Recordings don't travel.
- GitHub Pages is for sites that aren't a business, with a soft limit of 100 GB of traffic a month.

## The chord database
About 900 songs have chords that music researchers timed on the recording, from the collections in [ChoCo](https://github.com/smashub/choco) (CC BY 4.0): McGill Billboard, Isophonics, Robbie Williams and uspop2002. `tools/complete.py` adds the number of lyrics on LRCLIB whose recording is as long and whose lines fall where the researchers heard singing, and videos of the same length that YouTube's player allowed three times out of three (`tools/plays.cjs`; it checks that nothing is refused, not the sound). Only a song with all three is called complete. The rest is unchecked. On 193 songs that are in both, the spread-out chords of an unchecked chart were right 29% of the time, so the site says so.

`public/songbook` holds charts for about 70,000 songs, from [Chordonomicon](https://arxiv.org/abs/2410.22046). It has no lyrics, timing or strumming, and many charts are attached to the wrong song. Each chart is therefore marked with whether its key matches the one measured from the real recording (about four in ten do), and the site never calls one verified. With a recording, `src/songbook/match.js` compares the two and drops charts that don't fit. About 31,000 songs come with up to three videos on YouTube, linked by the editors of MusicBrainz and Wikidata. In a test about 4 in 10 may not play on other sites, so the song page tries them in turn, then YouTube's search if there is a key. Without a recording, the words are looked up on LRCLIB when the song is first opened. Most have a time for every line, so the page follows the music line by line. Which section a line belongs to, and which word a chord sits on, are worked out in `src/songbook/lay.js` and stay a guess. `tools/songbook.py` and `tools/build-songbook.mjs` rebuild it.

The data is licensed for **non-commercial use only**. Delete `public/songbook` before using this for a business. The tab model below has the same limit.

## Run it on a computer
Needs Node 22 or newer. `npm install`, then `npm run dev`. `npm test` runs the checks.

## Where things are
| Part | Files | Kind |
|---|---|---|
| Song sources (file now, licensed provider later) | `src/sources.js` | |
| Looking songs up in the chord database | `src/songbook/book.js`, `match.js`, `public/songbook` | charts typed in by people, unverified |
| Chords copied from other websites | `src/songbook/pasted.js` | as written on the site, unverified. The app never fetches those pages: browsers block it, and terms such as Ultimate Guitar's forbid it |
| Copied chords on a song that was heard | `src/songbook/guide.js` | as written, unverified. Beat by beat, the lines and chords of the sheet are matched to the heard chords and words, in any key |
| Finding songs in one box | `findSongs` in `src/main.js`, `match` in `src/songbook/book.js` | word matching |
| Lyrics over a database chart | `src/songbook/lay.js` | estimate |
| Reading audio | `src/analysis/audio.js`, `cqt.js`, `fft.js` | signal processing |
| Chords | `src/analysis/chords.js`, `public/models` | AI (lv-chordia) |
| Beats and bars | `src/analysis/beatnet.js`, `public/models` | AI (Beat This!) |
| Words | `src/analysis/words.js` picks the model for the language, `lyrics.worker.js` runs it, `parakeet.js` for Russian, Swedish and Ukrainian | AI (Cohere Transcribe 2, ivrit.ai, Whisper, Parakeet) |
| When known words are sung | `src/analysis/singalong.js`, `follow.js` | AI (Whisper) |
| Prayers and Bible verses in Hebrew songs | `src/analysis/texts.js` compares heard words with `public/texts/he.txt`, made by `tools/texts.py` | Text matching |
| Words and chord names from the person's other songs | `src/learn.js` decides, `src/analysis/known.js` compares, `src/data/spread.js` updates saved songs | Text matching |
| Which language is sung | `src/analysis/lyrics.worker.js` | AI (Whisper) |
| Guitar out of the band | `src/analysis/stems.worker.js` | AI (Demucs) |
| Fitting pasted lyrics, laying out the page | `src/analysis/lyrics.js`, `sheet.js` | text matching |
| Guitar tabs, only when asked for | `src/tab`, `src/ui/tab.js`, `src/ui/guitar.js` | arranged from the chords, heard by AI, or your own |
| Tab from the guitar alone | `src/analysis/tab.worker.js`, `guitab` | AI (Guitab) |
| One steady tempo from the beats | `src/analysis/beats.js` | ordinary code |
| Strumming | `src/analysis/strumming.js` | estimate |
| A suggested strum when none was heard | `src/analysis/suggest.js` | a rule: meter, tempo and how often chords change |
| Capo, keys, fingerings | `src/theory.js` | music theory |
| Sending songs between devices | `src/share.js`, `src/ui/send.js` | |
| Sharing songs with other people | `src/data/shared.js`, `src/ui/shared.js` | encrypted with the key |
| Searching YouTube | `src/data/youtube.js`, `src/ui/youtube.js` | |
| Playing along: the recording, YouTube or no sound, with speed and mute | `src/ui/players.js`, playback in `src/ui/song.js` | |
| Songs on the device | `src/data/library.js` | |
| Pages | `index.html`, `src/main.js`, `src/ui` | |
| Opening without a connection, and staying whole through an update | `src/sw.js`, filled in by `vite.config.js` | |

To swap a model or move a step to a server, change its function in `src/analysis/index.js`.

## Credits
Hebrew texts from [Sefaria](https://www.sefaria.org/texts): the Bible and older prayer books are public domain, the Edot HaMizrach siddur by Shaliehsaboo is CC0, and the siddurim, machzorim and selichot of Metsudah Publications, New York are [CC BY](https://creativecommons.org/licenses/by/4.0/). Vowel marks and repeated passages were removed. The candle-lighting prayer follows [Hebrew Wikisource](https://he.wikisource.org/wiki/סדר_הדלקת_נרות_שבת).

Timed chords from ChoCo by de Berardinis and others ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), shortened. Videos also from [Discogs](https://www.discogs.com) (CC0, [as Parquet](https://huggingface.co/datasets/tompipe/discogs)). Chords from Chordonomicon by Kantarelis, Thomas, Lyberatos, Dervakos and Stamou ([CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)), cut down and repacked. Videos also from Wikidata, through [YouTube Music Hits](https://huggingface.co/datasets/akbargherbal/youtube-music-hits) (MIT). Song names and videos from [MusicBrainz](https://musicbrainz.org) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/), [as Parquet](https://huggingface.co/datasets/tompipe/musicbrainz)), [VictorHu0602](https://huggingface.co/datasets/VictorHu0602/spotifymusic_73countries) (Apache 2.0), [Exgeds](https://huggingface.co/datasets/Exgeds/almost-a-million-spotify-tracks) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) and maharshipandya's Spotify tracks dataset (BSD).

Chord model from [lv-chordia](https://pypi.org/project/lv-chordia/) (MIT), converted to ONNX; `chords-v3.onnx` holds two of its five networks, which scored the same as all five here. `chords-fast-v2.onnx` is the same network, taught further with clips from the [FMA dataset](https://github.com/mdeff/fma) at double speed, to answer as it does at normal speed. [Guitab](https://github.com/DanieleMorotti/guitab) by Daniele Morotti for tabs (code MIT, model [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), downloaded from its own page). [Cohere Transcribe 2](https://huggingface.co/onnx-community/cohere-transcribe-2.0-ONNX) (Apache 2.0). Hebrew model by [ivrit.ai](https://huggingface.co/ivrit-ai/whisper-large-v3-turbo) (Apache 2.0), [converted](https://huggingface.co/instush/ivrit-whisper-large-v3-turbo-timestamped-onnx) by instush. [Whisper](https://huggingface.co/onnx-community/whisper-base_timestamped) by OpenAI. [Parakeet TDT 0.6B](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx) by NVIDIA (CC BY 4.0). [Beat This!](https://github.com/CPJKU/beat_this) (MIT). [Demucs](https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx) by Meta (MIT). [ONNX Runtime](https://onnxruntime.ai) (MIT). [Transformers.js](https://github.com/huggingface/transformers.js) (Apache 2.0). [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).
