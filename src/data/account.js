// Sign-in and the online copy of the library. Only this file knows about Supabase.
const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const accountsOn = Boolean(url && key);

let client;
async function supabase() {
  client ??= import("@supabase/supabase-js").then(({ createClient }) => createClient(url, key));
  return client;
}
const SAY = {
  invalid_credentials: "That email and password don't match an account.",
  user_already_exists: "That email already has an account. Sign in instead.",
  weak_password: "Choose a longer password, at least 8 characters.",
  email_not_confirmed: "Open the link in the email we sent you, then sign in.",
  over_request_rate_limit: "Too many tries. Wait a minute and try again.",
  over_email_send_rate_limit: "Too many sign-ups right now. Try again in an hour.",
};
function check({ data, error }) {
  if (error) throw new Error(SAY[error.code] || error.message || "The account service can't be reached.");
  return data;
}

/** Calls `use(user | null)` now and whenever someone signs in or out. */
export async function onUser(use) {
  if (!accountsOn) return use(null);
  let last;
  (await supabase()).auth.onAuthStateChange((_, session) => {
    const user = session?.user ? { id: session.user.id, email: session.user.email } : null;
    if (user?.id === last) return;
    last = user?.id ?? null;
    setTimeout(use, 0, user);
  });
}
export const signIn = async (email, password) => check(await (await supabase()).auth.signInWithPassword({ email, password }));
/** True when signed in straight away, false when an email has to be confirmed first. */
export const signUp = async (email, password) => Boolean(check(await (await supabase()).auth.signUp({ email, password })).session);
export const signOut = async () => check(await (await supabase()).auth.signOut({ scope: "local" }));
export async function deleteAccount() {
  const s = await supabase();
  check(await s.rpc("delete_my_account"));
  await s.auth.signOut({ scope: "local" });
}

/** The online library: { list, get, put, remove }. */
export const cloud = {
  list: async () => check(await (await supabase()).from("songs").select("id, updated_at")).map((r) => ({ id: r.id, updated: Date.parse(r.updated_at) })),
  async get(ids) {
    const rows = check(await (await supabase()).from("songs").select("id, title, artist, youtube_id, chart, updated_at").in("id", ids));
    return rows.map((r) => ({ id: r.id, title: r.title, artist: r.artist, youtube: r.youtube_id, chart: r.chart, updated: Date.parse(r.updated_at) }));
  },
  async put(s) {
    check(await (await supabase()).from("songs").upsert({ id: s.id, title: s.title.slice(0, 200), artist: s.artist.slice(0, 200), youtube_id: s.youtube, chart: s.chart, updated_at: new Date(s.updated).toISOString() }));
  },
  remove: async (id) => { check(await (await supabase()).from("songs").delete().eq("id", id)); },
};
