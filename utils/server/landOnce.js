// ONE LANDING PER KEY. Several callers can ask for the same finished output at once; the work that
// lands it (a download, a mirror) runs once. While it runs every caller awaits the same promise;
// once it has landed, later callers get what it answered with no work at all. A landing that throws,
// or whose answer `whole` turns down, is kept by nobody: the next caller runs it again.
export const createLandOnce = ({ max, keepMs, now = () => Date.now(), whole = () => true }) => {
  const flying = new Map();
  const landed = new Map(); // key → { value, at }, oldest first
  const fresh = (key) => {
    const hit = landed.get(key);
    if (!hit) return null;
    if (now() - hit.at < keepMs) return hit;
    landed.delete(key);
    return null;
  };
  const keep = (key, value) => {
    landed.delete(key);
    landed.set(key, { value, at: now() });
    [...landed.keys()].slice(0, Math.max(0, landed.size - max)).forEach((k) => landed.delete(k));
  };
  return {
    // What a key landed as, if it is still kept.
    peek: (key) => fresh(key)?.value ?? null,
    run: (key, work) => {
      const hit = fresh(key);
      if (hit) return Promise.resolve(hit.value);
      if (flying.has(key)) return flying.get(key);
      const flight = Promise.resolve().then(work)
        .then((value) => { if (whole(value)) keep(key, value); return value; })
        .finally(() => flying.delete(key));
      flying.set(key, flight);
      return flight;
    },
    size: () => landed.size,
  };
};
