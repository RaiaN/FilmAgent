// WHERE THE PICTURES GO: the one on the stage as large as the room allows, the other directions beside
// it or under it, whichever leaves the stage larger, in whatever the stage cannot use.

const GAP = 10;
// the room kept for the shorter side of another direction's picture (many of them in a small window get
// less), and the most one may be of the stage
const LEAST = 76;
const MOST = 0.5;
// an arrangement stays while its stage is nearly as large as the best one's: a few pixels move nothing
const STAYS = 0.92;

// `kept` is the arrangement on screen.
// → { side: beside (true) or under it, stage: { w, h }, tile: { w, h }, columns }, or null with no room known
export const wallOf = ({ width, height, ratio, others = 0, kept = null }) => {
  if (!(width > 0 && height > 0)) return null;
  const fit = (w, h) => { const by = Math.max(0, Math.min(w, h * ratio)); return { w: Math.floor(by), h: Math.floor(by / ratio) }; };
  if (!others) return { side: true, stage: fit(width, height), tile: { w: 0, h: 0 }, columns: 0 };
  const least = ratio >= 1 ? { w: LEAST * ratio, h: LEAST } : { w: LEAST, h: LEAST / ratio };
  const layouts = [];
  for (let columns = 1; columns <= others; columns += 1) {
    const rows = Math.ceil(others / columns);
    const across = (columns - 1) * GAP;
    const down = (rows - 1) * GAP;
    const add = (side, stage) => {
      const [w, h] = side ? [width - stage.w - GAP, height] : [width, height - stage.h - GAP];
      const room = fit((w - across) / columns, (h - down) / rows);
      const tile = fit(Math.min(room.w, Math.max(least.w, stage.w * MOST)), Math.min(room.h, Math.max(least.h, stage.h * MOST)));
      layouts.push({ side, stage, tile, columns });
    };
    add(true, fit(width - GAP - columns * least.w - across, height));
    add(false, fit(width, height - GAP - rows * least.h - down));
  }
  // the larger stage; of two alike, the larger pictures beside it
  const best = layouts.sort((a, b) => (b.stage.w - a.stage.w) || (b.tile.w - a.tile.w))[0];
  const same = kept && layouts.find((x) => x.side === kept.side && x.columns === kept.columns);
  return same && same.stage.w >= best.stage.w * STAYS ? same : best;
};
export const WALL_GAP = GAP;
