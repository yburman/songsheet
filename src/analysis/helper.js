// Background threads that answer numbered requests.
export function helper(worker) {
  const waiting = new Map();
  let next = 0;
  worker.onmessage = ({ data: { id, progress, output, error } }) => {
    const w = waiting.get(id);
    if (progress !== undefined) return w.onProgress?.(progress);
    waiting.delete(id);
    if (error !== undefined) w.reject(new Error(error)); else w.resolve(output);
  };
  worker.onerror = (e) => { for (const w of waiting.values()) w.reject(new Error(e.message || "worker failed")); waiting.clear(); };
  return {
    ask: (job, input, { onProgress, moved = [] } = {}) => new Promise((resolve, reject) => {
      waiting.set(next, { resolve, reject, onProgress });
      worker.postMessage({ id: next++, job, input }, moved);
    }),
    stop: () => worker.terminate(),
  };
}

/** Shares requests among several threads, first come first served. With `timed`, a request's answer is { output, took }. `join(h, jobs)` lets another one help with those jobs, before any other thread that is idle. */
export function pool(helpers) {
  const idle = [...helpers], queue = [], special = new Map(), able = (h, job) => special.get(h)?.includes(job) ?? true;
  const free = (h) => { const k = queue.findIndex((q) => able(h, q.job)); if (k >= 0) queue.splice(k, 1)[0].go(h); else idle.push(h); };
  const share = async (job, input, timed = false) => {
    const k = idle.findLastIndex((h) => special.has(h) && able(h, job)), n = k >= 0 ? k : idle.findLastIndex((h) => able(h, job));
    const h = n >= 0 ? idle.splice(n, 1)[0] : await new Promise((go) => queue.push({ job, go }));
    const began = performance.now();
    try { const output = await h.ask(job, input); return timed ? { output, took: performance.now() - began } : output; } finally { free(h); }
  };
  share.join = (h, jobs) => { special.set(h, jobs); free(h); };
  return share;
}

export const phone = () => navigator.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/.test(navigator.userAgent);
/** Computers with 8 GB of memory or more. Browsers that don't say (Safari, Firefox) are taken at their word that they are computers. */
export const strong = () => !phone() && (navigator.deviceMemory ?? 8) >= 8;
export const spare = (most) => Math.max(1, Math.min(phone() ? 2 : most, (navigator.hardwareConcurrency || 2) - 1));
export const stopped = () => new DOMException("Stopped", "AbortError");
/** Rejects when `signal` fires, for racing against work that can't be interrupted. */
export function cut(signal) {
  const p = new Promise((_, no) => { if (signal?.aborted) no(stopped()); signal?.addEventListener("abort", () => no(stopped())); });
  p.catch(() => {});
  return p;
}
