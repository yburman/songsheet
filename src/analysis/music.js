// The jobs of the threads that listen to chords, beats and strumming, on the processor (music.worker.js) or the graphics chip (chip.worker.js).
import { BINS, estimateTuning, spectrogram } from "./cqt.js";
import { decode, findKey, snap } from "./chords.js";
import { hearBeats } from "./beatnet.js";
import { countBeats } from "./beats.js";
import { strumming } from "./strumming.js";

/** The jobs for one kind of engine: `ort` runs the networks on `device`, once `ready(engine)` has pointed it at its own files. */
export function listen({ ort, device, ready }) {
  let chords = null, plain = null, beats = null, bands = null;
  const open = (model) => ort.InferenceSession.create(model, { executionProviders: [device] });

  const jobs = {
    async load({ engine, beats: beatModel, filters }) {
      ready(engine);
      beats = await open(beatModel);
      bands = filters;
      return [true];
    },
    /** The chord network for the song, or the `plain` one for parts of it that are heard again at normal speed. */
    async chords({ model, plain: again }) {
      const net = await open(model);
      if (again) plain = net; else chords = net;
      return [true];
    },
    tune: ({ y, sr }) => [estimateTuning(y, sr)],
    /** Chord probabilities for one piece. `y` starts `skip` frames early, so the first notes are not cut off. */
    async hear({ y, sr, tuning, skip, frames, plain: again }) {
      const cqt = spectrogram(y, sr, tuning).data.slice(skip * BINS, (skip + frames) * BINS);
      const { probs } = await (again ? plain : chords).run({ cqt: new ort.Tensor("float32", cqt, [1, frames, BINS]) });
      return [probs.data];
    },
    /** The chords so far, without timing. */
    sketch: ({ probs, frames }) => [decode(probs, frames)],
    /** The beat network's opinion of one piece of the song (see beatPiece). */
    async beats({ y, lead }) {
      return [await hearBeats(y, lead, !lead, bands, async (x) => {
        const out = await beats.run({ x: new ort.Tensor("float32", x, [1, 1500, 128]) });
        return { beat: out.beat.data, downbeat: out.downbeat.data };
      })];
    },
    finish({ y, sr, probs, frames, beats: heard }) {
      const duration = y.length / sr, count = countBeats(heard, duration), found = snap(decode(probs, frames), count.beats, duration);
      return [{ ...count, chords: found, key: findKey(found), strum: found.length ? strumming(y, sr, count) : null }];
    },
    strum: ({ y, sr, count }) => [strumming(y, sr, count)],
  };

  onmessage = async ({ data: { id, job, input } }) => {
    try {
      const [output, moved = []] = await jobs[job](input);
      postMessage({ id, output }, moved);
    } catch (e) {
      postMessage({ id, error: String(e?.message || e) });
    }
  };
}
