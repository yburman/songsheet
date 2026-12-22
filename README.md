# Songsheet

Add a song and get its chords over the lyrics, with fingerings, a strumming pattern, capo and key changes. All listening happens in the visitor's browser, so there is no processing server to pay for.

## Put it online

You need free accounts at GitHub, Supabase and Vercel. None of them needs a card for this.

**1. Supabase (accounts and saved songs)**
1. Create a project on the Free plan.
2. Open **SQL Editor**, paste all of `supabase/schema.sql`, press **Run**.
3. Open **Authentication > Sign In / Providers > Email** and turn **Confirm email** off. Supabase's built-in email only reaches the project's own team, so with it on nobody else could sign up.
4. In the project's **Connect** window or API key settings, copy the **Project URL** and the **publishable** key (starts with `sb_publishable_`). Never use the secret key here.

**2. Vercel (the website)**
1. Choose **Add New > Project** on the Hobby plan and import this repository.
2. Under **Environment Variables** add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` with the two values from step 1.
3. Press **Deploy**.

Every push to `main` puts a new version online. After changing an environment variable, redeploy.

**3. Tell Supabase the address.** In **Authentication > URL Configuration**, set **Site URL** to your `https://….vercel.app` address.

Without the two variables the app still works, and songs are saved in the browser only.

## Good to know
- There is no password reset yet. It needs an email sender such as Brevo's free plan, set under Supabase's **SMTP settings**.
- Supabase pauses a free project after about a week without use. Songs on the device still open. Press **Restore** in Supabase to bring accounts back.
- Vercel's Hobby plan is for personal, non-commercial use. It pauses the site if the free limits are passed.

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
| Songs on the device | `src/data/library.js` | |
| Accounts and online songs | `src/data/account.js`, `supabase/schema.sql` | |
| Pages | `index.html`, `src/main.js`, `src/ui` | |

To swap a model or move a step to a server, change its function in `src/analysis/index.js`.

## Credits
Chord model from [lv-chordia](https://pypi.org/project/lv-chordia/) (MIT), converted to ONNX. [Whisper](https://huggingface.co/onnx-community/whisper-base_timestamped) by OpenAI. [ONNX Runtime](https://onnxruntime.ai) (MIT). [Transformers.js](https://github.com/huggingface/transformers.js) (Apache 2.0).
