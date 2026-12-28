// Small in-memory limiter: "at most N hits per window per key". Good enough for one server process.
export function limiter({ max, windowMs, message }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  const entry = (key) => {
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset <= now) { e = { n: 0, reset: now + windowMs }; hits.set(key, e); }
    return e;
  };
  return {
    // call before doing the work: returns an error body if the key is blocked
    blocked(key) {
      const e = entry(key);
      if (e.n < max) return null;
      const mins = Math.max(1, Math.ceil((e.reset - Date.now()) / 60000));
      return { error: `${message} Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, retryAfter: Math.ceil((e.reset - Date.now()) / 1000) };
    },
    hit(key) { entry(key).n += 1; },
    clear(key) { hits.delete(key); },
  };
}
