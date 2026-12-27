// Lets the graphics chip take over the heavy listening for chords and beats. Chips and their drivers differ, so it first does a piece that the
// processor has done, and only helps when it gives the same answer sooner. When it fails later on, the processor does its piece after all.

const NEAR = { hear: 0.03, beats: 0.3 }; // how far apart any two numbers may be: chances of chords, and scores of beats
const LATE = 5; // times as long as the processor took, after which the chip is given up

const lists = (answer) => (answer.length === undefined ? Object.values(answer) : [answer]);
/** Whether two answers of the same job are the same but for rounding. */
export function agrees(job, a, b) {
  const x = lists(a), y = lists(b);
  return x.length === y.length && x.every((l, i) => l.length === y[i].length && l.every((v, k) => Math.abs(v - y[i][k]) <= NEAR[job]));
}
const within = (promise, ms) => { let timer; return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error("too slow")), ms); })]).finally(() => clearTimeout(timer)); };

/** Whether there is a real graphics chip that pages may use. */
export async function hasChip() {
  const a = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" }).catch(() => null);
  return !!a && !(a.info?.isFallbackAdapter ?? a.isFallbackAdapter);
}

/**
 * `h` is a thread that works on the chip and has its networks. `trials` are jobs that the processor has done: { job, input, output, took }, `took` in ms.
 * Returns { helper, jobs }: the jobs it is good for, and the thread wrapped so that `spare`, a thread on the processor, steps in when it fails.
 */
export async function tryChip(h, trials, spare) {
  const jobs = [], late = {};
  for (const { job, input, output, took } of trials) {
    try {
      late[job] = Math.max(4000, LATE * took);
      await within(h.ask(job, input), 4 * late[job]); // the first time, the chip's programs are still being made
      const began = performance.now(), answer = await within(h.ask(job, input), took);
      if (agrees(job, answer, output)) jobs.push(job); else console.warn(`the graphics chip hears ${job} differently`);
      console.debug(`${job}: chip ${Math.round(performance.now() - began)} ms, processor ${Math.round(took)} ms`);
    } catch (e) { console.debug(`${job} stays on the processor`, e.message); break; }
  }
  let broken = false;
  const ask = async (job, input) => {
    if (!broken) try { return await within(h.ask(job, input), late[job]); } catch (e) { broken = true; h.stop(); console.warn("graphics chip", e); }
    return spare.ask(job, input);
  };
  return { jobs, helper: { ask, stop: () => h.stop() } };
}
