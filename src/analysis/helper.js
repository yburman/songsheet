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

/** Shares requests among several threads, first come first served. */
export function pool(helpers) {
  const idle = [...helpers], queue = [];
  return async (job, input) => {
    const h = idle.pop() ?? (await new Promise((ok) => queue.push(ok)));
    try { return await h.ask(job, input); } finally { const next = queue.shift(); if (next) next(h); else idle.push(h); }
  };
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
