/**
 * Counts attempts per key and blocks a key that has too many, until its window is over.
 * In memory: there is one BFF, and a restart clearing it is fine.
 */
export const limitAttempts = (max: number, windowMs: number) => {
  const entries = new Map<string, { count: number; until: number }>();
  return {
    isOver: (key: string, now = Date.now()) => {
      const entry = entries.get(key);
      return entry != null && entry.until > now && entry.count >= max;
    },
    add: (key: string, now = Date.now()) => {
      for (const [old, entry] of entries) if (entry.until <= now) entries.delete(old);
      const entry = entries.get(key);
      if (entry) entry.count += 1;
      else entries.set(key, { count: 1, until: now + windowMs });
    },
    /** Takes one attempt back, for one that turned out fine. */
    undo: (key: string) => {
      const entry = entries.get(key);
      if (entry && entry.count > 0) entry.count -= 1;
    },
    clear: (key: string) => entries.delete(key),
  };
};
