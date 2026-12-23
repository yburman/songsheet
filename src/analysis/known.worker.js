// Compares heard words with the person's other songs, away from the page so it stays smooth.
import { recognize } from "./known.js";

onmessage = ({ data: { id, input } }) => {
  try { postMessage({ id, output: recognize(input.heard, input.sources) }); } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
