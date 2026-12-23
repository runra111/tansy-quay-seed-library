// Seed drawings, one per crop, centred on 0,0 and about 7 units long. All text put into
// markup here comes from this file, never from another site.
const SHAPES = {
  maize: ["M0 3.5C-1.5 3.3-3.1.4-2.9-1.6-2.7-3.5 2.7-3.5 2.9-1.6 3.1.4 1.5 3.3 0 3.5Z", "M-1.3-1C-1.1 1.6 1.1 1.6 1.3-1"],
  bean: ["M-3.4.5C-3.6-2.3-1-3-.1-2.9 2.6-2.8 3.7-1 3.4 1 3 2.9.9 2.6.5 1.5.2.8-.7.9-1 1.6-1.4 2.7-3.2 2.4-3.4.5Z", "M-2-.9C-.8-1.9 1.1-1.8 2-.7"],
  cowpea: ["M-2.8.3C-2.8-2-.9-2.5 0-2.5 2-2.5 3-1 2.8.8 2.6 2.4 1 2.6 0 2 -1 2.6-2.7 2.1-2.8.3Z", "M-.9 1.2A.9.7 0 1 0 .9 1.2 .9.7 0 1 0-.9 1.2"],
  squash: ["M0 3.9C-1.1 3.6-2.7 1.4-2.6-.9-2.4-3.6 2.4-3.6 2.6-.9 2.7 1.4 1.1 3.6 0 3.9Z", "M0 2.6C-.9 2.2-1.7.8-1.6-.8-1.4-2.4 1.4-2.4 1.6-.8 1.7.8.9 2.2 0 2.6Z"],
  lettuce: ["M0 3.7C-.9 2.6-1.4.4-1.2-1.6-1-3.2-.4-3.8 0-3.8 .4-3.8 1-3.2 1.2-1.6 1.4.4.9 2.6 0 3.7Z", "M-.4-2.8V2.2M.4-2.8V2.2"],
  onion: ["M-2.1 2.4-2.7-.6-.6-2.8 2.2-1.9 2.6 1.1.4 2.8Z", "M-2.7-.6.4.3 2.6 1.1M.4.3-.6-2.8"],
  beet: ["M-1.2 3C-2.4 2.8-2.6 1.6-3.2.9-3.7-.4-2.7-1.2-2.4-2-1.6-3.2-.5-2.6.3-3 1.6-3.3 2.4-2.2 2.8-1.4 3.6-.6 3.1.5 2.9 1.3 2.6 2.6 1.4 2.4.6 2.9 0 3.3-.7 3.2-1.2 3Z", "M-1.4-.8A.8.8 0 1 0-1.3-.7M1.3 1A.8.8 0 1 0 1.4 1.1M1-1.6A.6.6 0 1 0 1.1-1.5"],
};
const ROOTS = ["M0 3C.1 4.8 1.6 5.6 3.2 5.1", "M0 3C-.2 4.9-1.9 5.4-3.1 4.6", "M0 3C.6 4.6-.5 5.4-1.6 6"];

/** One seed at x, y as SVG markup. */
export function seedMarkup(shape, { x = 0, y = 0, turn = 0, scale = 1, root = 0, dead = false } = {}) {
  const [grain, hull] = SHAPES[shape] || SHAPES.bean;
  const sprout = root === null ? "" : `<path class="root" d="${ROOTS[root % ROOTS.length]}"/>`;
  return `<g${dead ? ' class="dead"' : ""} transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn}) scale(${scale})">${sprout}<path class="grain" d="${grain}"/><path class="hull" d="${hull}"/></g>`;
}

/** Small repeatable random numbers from a text, so a drawing never changes between visits. */
export function randomFrom(text) {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) + 0x6d2b79f5 | 0;
    let mixed = Math.imul(state ^ (state >>> 13), 3266489909);
    mixed ^= mixed >>> 16;
    return (mixed >>> 0) / 4294967296;
  };
}

/** The order in which 100 seeds of a lot die: a fixed shuffle of 0 to 99. */
export function deathOrder(id) {
  const random = randomFrom(id);
  const order = Array.from({ length: 100 }, (_, i) => i);
  for (let i = 99; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
