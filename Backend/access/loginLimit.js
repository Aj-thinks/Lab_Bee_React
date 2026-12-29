// Wrong passwords at login: after a few for one account from one address, or many from one
// address, login waits until the time is over. Kept in memory (one backend process), so a
// restart clears it. Counted per account AND address, so nobody can lock a colleague out from
// another place; the lab shares one address, so that limit is much higher.

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 8;
const MAX_PER_ADDRESS = 60;

const tries = new Map(); // key -> { start, n }

const current = (key, now) => {
  const t = tries.get(key);
  if (t && now - t.start < WINDOW_MS) return t;
  if (t) tries.delete(key);
  return null;
};
const keysOf = (ip, email) => [
  [`${ip}|${email}`, MAX_PER_ACCOUNT],
  [`${ip}|`, MAX_PER_ADDRESS],
];

/** Minutes to wait before the next login, or 0 */
function minutesToWait(ip, email, now = Date.now()) {
  const left = keysOf(ip, email).map(([key, max]) => {
    const t = current(key, now);
    return t && t.n >= max ? t.start + WINDOW_MS - now : 0;
  });
  return Math.ceil(Math.max(...left) / 60000);
}

/** Count a try. Called before the password is checked, so many tries at once can't slip through */
function countTry(ip, email, now = Date.now()) {
  for (const [key] of keysOf(ip, email)) {
    const t = current(key, now);
    if (t) t.n += 1;
    else tries.set(key, { start: now, n: 1 });
  }
  if (tries.size > 5000) for (const key of [...tries.keys()]) current(key, now);
}

/** The password was right: this account starts at 0 again, and the try is taken off the address */
function loginWorked(ip, email) {
  tries.delete(`${ip}|${email}`);
  const t = tries.get(`${ip}|`);
  if (t) t.n = Math.max(t.n - 1, 0);
}

module.exports = { minutesToWait, countTry, loginWorked };
