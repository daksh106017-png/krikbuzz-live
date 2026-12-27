export function createRateLimiter({ windowMs, max, message }) {
  const windows = new Map();
  if (!Number.isInteger(windowMs) || windowMs < 1 || !Number.isInteger(max) || max < 1) {
    throw new TypeError("Rate limiter requires positive integer windowMs and max values");
  }

  return function rateLimit(req, res, next) {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || "unknown";
    let entry = windows.get(key);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      windows.set(key, entry);
    }

    entry.count += 1;

    // Opportunistically remove expired entries so the map does not grow forever.
    if (windows.size > 1000) {
      for (const [address, value] of windows) {
        if (now >= value.resetAt) windows.delete(address);
      }
    }

    res.set("RateLimit-Limit", String(max));
    res.set("RateLimit-Remaining", String(Math.max(0, max - entry.count)));
    res.set("RateLimit-Reset", String(Math.max(0, Math.ceil((entry.resetAt - now) / 1000))));

    if (entry.count > max) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
      return res.status(429).json({ error: message || "Too many requests. Please try again later." });
    }

    next();
  };
}
