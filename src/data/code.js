// A short code that connects another device to the online library: a phone's Home Screen app can't be reached by a link or a scanned code.
// The connection holds a long GitHub key, so it can't fit in the code. It is encrypted and left with ntfy.sh, a free message service,
// which drops it after 12 hours. Where it lies and what opens it are both worked out from the code, which ntfy.sh never sees.
import { derive, LETTERS, randomKey, tidy } from "./shared.js";
import { invitation, readInvitation, Trouble } from "./online.js";

const LENGTH = 12; // two more than a sharing key: this one opens the whole library, and can't be mistaken for the other
let relay = "https://ntfy.sh";
/** For tests. */
export const useRelay = (address) => { relay = address; };

export const isCode = (text) => { const c = tidy(text); return c.length === LENGTH && [...c].every((x) => LETTERS.includes(x)); };
export const showCode = (code) => code.match(/.{4}/g).join("-");
const place = (code) => derive(code, "lyricord-connect");
const base64 = (bytes) => btoa(String.fromCharCode(...bytes));

/** Leave this device's connection for another one. Resolves to the code that finds it. */
export async function leave(what = invitation()) {
  const code = randomKey(LENGTH), { file, lock } = await place(code), iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, lock, new TextEncoder().encode(what)));
  let r;
  try { r = await fetch(`${relay}/${file}`, { method: "POST", headers: { Firebase: "no" }, body: base64(Uint8Array.of(...iv, ...sealed)) }); } catch { throw new Trouble("A code could not be made. Check your connection, or use one of the other ways."); }
  if (!r.ok) throw new Trouble("A code could not be made just now. Use one of the other ways.");
  return code;
}

/** The connection behind a code, as accept() takes it. */
export async function collect(text) {
  const { file, lock } = await place(tidy(text));
  let r;
  try { r = await fetch(`${relay}/${file}/json?poll=1&since=all`, { cache: "no-store" }); } catch { throw new Trouble("The code could not be looked up. Check your connection and try again."); }
  if (!r.ok) throw new Trouble("The code could not be looked up just now. Try again in a few minutes.");
  for (const line of (await r.text()).split("\n").filter(Boolean).reverse()) {
    try {
      const { event, message } = JSON.parse(line);
      if (event !== "message") continue;
      const bytes = Uint8Array.from(atob(message), (c) => c.charCodeAt(0));
      const what = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, lock, bytes.subarray(12)));
      readInvitation(what);
      return what;
    } catch { /* not ours */ }
  }
  throw new Trouble("Nothing was found with that code. Check it for a typing mistake. Codes stop working after 12 hours, so you may need a new one.");
}
