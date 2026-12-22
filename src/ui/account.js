import { deleteAccount, signIn, signOut, signUp } from "../data/account.js";
import { button, closeBox, done, el, field, openBox, sureButton } from "./dom.js";

export function accountBox(user, { beforeLeaving }) {
  if (user) return signedIn(user, beforeLeaving);
  form(false);
}

function form(creating) {
  const email = field("Email", { type: "email", autocomplete: "email", required: true });
  const password = field("Password", { type: "password", autocomplete: creating ? "new-password" : "current-password", minLength: creating ? 8 : 1, required: true });
  const error = el("p", "error"), go = Object.assign(el("button", "primary", creating ? "Create account" : "Sign in"), { type: "submit" });
  error.setAttribute("role", "alert");
  const f = el("form", "stack", email.node, password.node, error, go);
  f.onsubmit = async (e) => {
    e.preventDefault();
    go.disabled = true;
    error.textContent = "";
    try {
      const who = [email.input.value.trim(), password.input.value];
      if (creating && !(await signUp(...who))) {
        return openBox(el("h2", "", "Check your email"), el("p", "", "Open the link we sent you, then come back and sign in."), done());
      }
      if (!creating) await signIn(...who);
      closeBox();
    } catch (err) { error.textContent = err.message; } finally { go.disabled = false; }
  };
  openBox(el("h2", "", creating ? "Create an account" : "Sign in"),
    el("p", "", "Keeps your songs together on every device you use. Songs already on this device join your account. Recordings stay on this device."),
    f, button("plain", creating ? "I already have an account" : "Create an account", () => form(!creating)));
}

function signedIn(user, beforeLeaving) {
  const error = el("p", "error");
  const attempt = (work) => async () => { try { await work(); closeBox(); } catch (e) { error.textContent = e.message; } };
  openBox(el("h2", "", "Your account"), el("p", "", `Signed in as ${user.email}. Your charts are saved online.`), error,
    button("done", "Sign out", attempt(async () => { await beforeLeaving(); await signOut(); })),
    el("p", "small", "Signing out takes your songs and their recordings off this device. The charts stay in your account."),
    sureButton("plain danger", "Delete my account and songs", "Press again to delete everything", attempt(deleteAccount)));
}
