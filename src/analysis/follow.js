// Finds the moment each word is sung when the words are already known. A Whisper model reads the words along with the sound, once,
// and where its attention rests while it reads a word tells where that word is. Much quicker than writing the words down, and it can't mishear.
const FRAME = 0.02, WIDE = 7; // seconds per step of the model's hearing; steps that are smoothed over
const LONG = 15, RISE = 0.6; // steps a token may take without a closer look; how much of its attention marks its start
export const WINDOW = 28; // seconds of sound handed over at once, a little less than the model's half minute

const PAUSE = 15, TAIL = 12; // a longer break ends a piece; and how long the last line may take

/**
 * The next piece of sound to read along with, from line `i` on: { from, to, last }. `lines` are { t } in seconds, in order. It starts a little
 * before its first line and ends a little after the next one starts, so a long break without singing is left out.
 */
export function pieceFrom(lines, i, duration = Infinity, slack = 1.5) {
  const from = Math.max(0, lines[i].t - slack), end = (k) => Math.min(lines[k].t + TAIL, lines[k + 1]?.t ?? Infinity) + slack;
  let last = i;
  while (last + 1 < lines.length && end(last + 1) - from <= WINDOW && lines[last + 1].t - lines[last].t < PAUSE) last++;
  return { from, to: Math.min(duration, from + WINDOW, end(last)), last };
}

/** Middle value of `WIDE` neighbours. */
function smooth(row, n) {
  const out = new Float32Array(n), half = WIDE >> 1, near = new Float32Array(WIDE);
  for (let i = 0; i < n; i++) { for (let k = 0; k < WIDE; k++) near[k] = row[Math.min(n - 1, Math.max(0, i + k - half))]; near.sort(); out[i] = near[half]; }
  return out;
}

/**
 * `rows` holds one Float32Array of attention over time for each token, per chosen head: rows[head][token][step].
 * `limits` gives each token [earliest, latest] in seconds within the piece. Returns the moment each token starts, in seconds.
 */
export function path(rows, steps, limits) {
  const n = rows[0].length, cost = new Float32Array(n * steps);
  for (const head of rows) head.forEach((row, i) => {
    const s = smooth(row, steps);
    let mean = 0, dev = 0;
    for (const v of s) mean += v / steps;
    for (const v of s) dev += (v - mean) ** 2 / steps;
    dev = Math.sqrt(dev) + 1e-9;
    for (let t = 0; t < steps; t++) cost[i * steps + t] -= (s[t] - mean) / dev / rows.length;
  });
  const all = new Float64Array(n * steps).fill(Infinity), back = new Uint8Array(n * steps);
  const off = (i, t) => { const s = t * FRAME, [a, b] = limits[i]; return s < a ? 2 * (a - s) + 1 : s > b ? 2 * (s - b) + 1 : 0; };
  for (let i = 0; i < n; i++) for (let t = 0; t < steps; t++) {
    const k = i * steps + t, c = cost[k] + off(i, t);
    if (!i && !t) { all[k] = c; continue; }
    const stay = t ? all[k - 1] : Infinity, next = i && t ? all[k - steps - 1] : Infinity, down = i ? all[k - steps] : Infinity;
    const best = Math.min(stay, next, down);
    all[k] = best + c;
    back[k] = best === next ? 1 : best === stay ? 0 : 2;
  }
  const starts = new Float64Array(n);
  let until = steps; // where the token's stretch ends
  // The silence before a line counts to its first word, so a token starts where the attention really turns to it.
  const rise = (i, t) => {
    if (until - t < LONG) return t;
    const row = cost.subarray(i * steps + t, i * steps + until);
    let least = 0, top = 0;
    row.forEach((c, k) => { if (c > row[least]) least = k; if (c < row[top]) top = k; });
    const enough = row[least] - RISE * (row[least] - row[top]);
    while (top && row[top - 1] <= enough) top--;
    return t + top;
  };
  for (let i = n - 1, t = steps - 1; i >= 0 && t >= 0;) { const b = back[i * steps + t]; if (b === 0 && t) { t--; continue; } starts[i] = rise(i, t) * FRAME; until = t; if (b === 1) t--; i--; }
  return starts;
}

const EARLY = 0.03, NEXT = 3; // the attention runs this many seconds ahead of the voice, and is clearest this many tokens later
const VOWELS = /[\u0591-\u05c7]/g; // Hebrew vowel marks, which the model never writes
const CRUMB = 0.9; // seconds
const FULLEST = 440; // tokens the model can take at once

/** Wraps a Whisper model that tells where its attention was. `T` makes tensors: T(type, data, dims). */
export function reader({ net, prepare, tokenizer, T }) {
  const { lang_to_id: codes, alignment_heads: heads } = net.generation_config, tokens = (text) => tokenizer.encode(` ${text.replace(VOWELS, "")}`, { add_special_tokens: false });
  const start = (language) => [50258, codes[`<|${language}|>`] ?? codes["<|en|>"], 50359, 50363]; // begin, language, transcribe, no time stamps
  const read = (heard, ids) => net({ encoder_outputs: heard, decoder_input_ids: T("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]) });
  /** How well the model could imagine hearing these words here: the mean log chance of each token. */
  function chance({ logits }, ids, to = ids.length) {
    const size = logits.dims[2], d = logits.data;
    let sum = 0;
    for (let i = 4; i < to; i++) {
      const row = d.subarray((i - 1) * size, i * size);
      let top = -Infinity, all = 0;
      for (const v of row) if (v > top) top = v;
      for (const v of row) all += Math.exp(v - top);
      sum += row[ids[i]] - top - Math.log(all);
    }
    return to > 4 ? sum / (to - 4) : -Infinity;
  }
  return {
    /** What the model hears in up to half a minute of sound, to be read along with several times. */
    async hear(audio) {
      const { input_features } = await prepare(audio), { last_hidden_state } = await net.sessions.model.run({ input_features: input_features.ort_tensor ?? input_features });
      return T("float32", last_hidden_state.data, last_hidden_state.dims);
    },
    async fit(heard, language, text) {
      const ids = [...start(language), ...tokens(text)].slice(0, FULLEST);
      return chance(await read(heard, ids), ids);
    },
    /** `lines` are { words: [text], from, to, at? }: the words, between which seconds of the piece they can be, and when they should start. Returns { times, fit }. */
    async follow(heard, language, lines, seconds) {
      const ids = start(language), firsts = [], openings = [], limits = [];
      for (const { words, from, to, at = -Infinity } of lines) for (const [k, w] of words.entries()) { if (!k) openings.push([ids.length - 4, at]); firsts.push(ids.length - 4); for (const t of tokens(w)) { ids.push(t); limits.push([from, to]); } }
      if (ids.length >= FULLEST) return null;
      ids.push(50257);
      limits.push([0, Infinity]);
      const out = await read(heard, ids), steps = Math.min(1500, Math.ceil(seconds / FRAME)), count = ids.length - 4;
      const rows = heads.map(([layer, head]) => {
        const { data, dims: [, , n, s] } = out[`cross_attentions.${layer}`];
        return Array.from({ length: count }, (_, i) => { const at = (head * n + Math.min(n - 1, i + NEXT)) * s; return data.subarray(at, at + steps); });
      });
      const starts = path(rows, steps, limits);
      // Sometimes only a crumb of the first word is taken for sung before the silence, and the rest after it.
      for (const [o, at] of openings) if (starts[o + 1] - starts[o] > CRUMB && starts[o] < at - 0.3) starts[o] = starts[o + 1] - 0.2;
      return { times: firsts.map((f) => Math.min(seconds, starts[f] + EARLY)), fit: chance(out, ids, ids.length - 1) };
    },
  };
}
