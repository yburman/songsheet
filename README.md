# Songsheet

Add a song and get its chords over the lyrics, with fingerings, a strumming pattern, capo and key changes. All listening happens in the visitor's browser, so there is no processing server to pay for.

## Put it online
GitHub Pages hosts it for free, with no database and no other accounts.

1. On a free GitHub account the repository must be **public** for Pages to work.
2. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Every push to `main` then tests, builds and publishes the site (`.github/workflows/pages.yml`). The first time, you may need to press **Run workflow** in the **Actions** tab.

The address is `https://<your name>.github.io/<repository>/`.

## Good to know
- Songs are saved in each visitor's own browser, and clearing browser data removes them.
- **Send** on a song's page copies its chart to another device as a scannable code or a link. The song is packed into the part of the address after `#`, which browsers never send to the host. Recordings don't travel.
- GitHub Pages is for sites that aren't a business, with a soft limit of 100 GB of traffic a month.

## Run it on a computer
Needs Node 22 or newer. `npm install`, then `npm run dev`. `npm test` runs the checks.

## Where things are
| Part | Files | Kind |
|---|---|---|
| Song sources (file now, licensed provider later) | `src/sources.js` | |
| Reading audio | `src/analysis/audio.js`, `cqt.js`, `fft.js` | signal processing |
| Chords | `src/analysis/chords.js`, `public/models` | AI (lv-chordia) |
| Words | `src/analysis/lyrics.worker.js` | AI (Whisper) |
| Fitting pasted lyrics, laying out the page | `src/analysis/lyrics.js`, `sheet.js` | text matching |
| Tempo and beats | `src/analysis/beats.js` | signal processing |
| Strumming | `src/analysis/strumming.js` | estimate |
| Capo, keys, fingerings | `src/theory.js` | music theory |
| Sending songs between devices | `src/share.js`, `src/ui/send.js` | |
| Songs on the device | `src/data/library.js` | |
| Pages | `index.html`, `src/main.js`, `src/ui` | |

To swap a model or move a step to a server, change its function in `src/analysis/index.js`.

## Credits
Chord model from [lv-chordia](https://pypi.org/project/lv-chordia/) (MIT), converted to ONNX. [Whisper](https://huggingface.co/onnx-community/whisper-base_timestamped) by OpenAI. [ONNX Runtime](https://onnxruntime.ai) (MIT). [Transformers.js](https://github.com/huggingface/transformers.js) (Apache 2.0). [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).
