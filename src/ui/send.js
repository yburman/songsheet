// The Send box: scan a code with the other device, or pass a link along.
import qrcode from "qrcode-generator";
import { toCodes, toLink } from "../share.js";
import { button, done, el, openBox, svg } from "./dom.js";

export const code = (address) => picture({ address });
function picture({ address, digits }) {
  const q = qrcode(0, "L");
  q.addData(address, "Byte");
  if (digits) q.addData(digits, "Numeric");
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return svg(`-4 -4 ${n + 8} ${n + 8}`, `<path d="${d}"/>`, "code");
}

export async function sendBox(song) {
  const page = location.href.split("#")[0], title = el("h2", "", "Send to another device");
  let codes, link;
  try { [codes, link] = await Promise.all([toCodes(song, page), toLink(song, page)]); } catch {
    return openBox(title, el("p", "", "This browser is too old to send songs. Update it and try again."), done());
  }
  const pictures = codes.map(picture), many = codes.length > 1, status = el("p", "small");
  status.setAttribute("role", "status");
  const copy = button("done", "Copy link", async () => {
    try { await navigator.clipboard.writeText(link); status.textContent = "Copied. Open it on the other device."; } catch { status.textContent = "This browser didn't allow copying."; }
  });
  const actions = [copy];
  if (navigator.share) {
    actions.unshift(button("done", "Share link", () => navigator.share({ title: song.title, url: link }).catch(() => {})));
  }
  const show = (i) => {
    const next = many ? [button("primary", i + 1 < codes.length ? `Next: code ${i + 2} of ${codes.length}` : "Back to code 1", () => { show((i + 1) % codes.length); document.querySelector("#box .primary").focus(); })] : [];
    openBox(title,
      el("p", "", many ? `Point your phone's camera at each code and open what it finds. This song needs ${codes.length} codes. This is code ${i + 1}.`
        : "Point your phone's camera at the code and open what it finds."),
      pictures[i], ...next, ...actions, status,
      el("p", "small", "The chords, words and your settings are sent. The recording is not, so add it on the other device if you want to hear it there."), done());
  };
  show(0);
}
