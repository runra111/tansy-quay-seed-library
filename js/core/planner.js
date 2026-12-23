// One library's own planning: which varieties go in which plot. Exact search, no model.
//
// A plan entry is { id, species, plot, guest }. A guest is a variety that belongs to
// another library. Rules checked for every entry:
//   1. the library accepts the species, and the plot exists;
//   2. the varieties in a plot fit its area at the published minimum population;
//   3. two varieties of one species are at least the isolation distance apart, measured
//      edge to edge between plots, so two in one plot are never allowed;
//   4. no known outside planting of the species is nearer than that;
//   5. the season's limits on grow-outs and on guests hold.
import { cropOf } from "./crops.js";
import { PRIORITY } from "./status.js";

const NODE_LIMIT = 300000;

/** Radius of a circle with the plot's area: the plot's edge as seen by its neighbours. */
export function plotRadius(plot) {
  return Math.sqrt(plot.areaM2 / Math.PI);
}

/** Edge-to-edge distance in metres between two plots of one library. */
export function plotGap(a, b) {
  if (a.code === b.code) return 0;
  return Math.max(0, Math.hypot(a.x - b.x, a.y - b.y) - plotRadius(a) - plotRadius(b));
}

export function outsideGap(plot, outside) {
  return Math.max(0, Math.hypot(plot.x - outside.x, plot.y - outside.y) - plotRadius(plot));
}

/** Value of growing one variety: its priority, less one point for posting seed to another library. */
export function valueOf(item) {
  return PRIORITY[item.status] * 10 - (item.guest ? 1 : 0);
}

/** Why a variety cannot go in a plot even when the plot is empty, or "". */
export function plotRefusal(library, plot, species) {
  const crop = cropOf(species);
  if (library.rules.refuses.includes(species)) return `${library.name} does not take ${crop.name.toLowerCase()}`;
  if (plot.areaM2 < crop.areaM2) return `plot ${plot.code} has ${plot.areaM2} m², ${crop.areaM2} m² needed`;
  for (const outside of library.outside) {
    if (outside.species !== species) continue;
    const gap = outsideGap(plot, outside);
    if (gap < crop.isolationM) return `${outside.note} is ${Math.round(gap)} m from plot ${plot.code}, ${Math.round(crop.isolationM)} m needed`;
  }
  return "";
}

function clash(library, plots, a, b) {
  if (a.species !== b.species) return false;
  return plotGap(plots.get(a.plot), plots.get(b.plot)) < cropOf(a.species).isolationM;
}

/**
 * The most valuable feasible set of varieties for one library, found by branch and bound.
 *
 * items: [{ id, species, status, guest }]. must: ids that have to be in the answer.
 * Returns { entries, value, exact }, or null when `must` cannot be met.
 */
export function bestSet(library, items, must = []) {
  const plots = new Map(library.plots.map((plot) => [plot.code, plot]));
  const forced = new Set(must);
  const options = [];
  for (const item of items) {
    const crop = cropOf(item.species);
    const codes = library.plots.filter((plot) => !plotRefusal(library, plot, item.species)).map((plot) => plot.code);
    if (codes.length) options.push({ ...item, codes, area: crop.areaM2, value: valueOf(item) + (forced.has(item.id) ? 1e6 : 0) });
    else if (forced.has(item.id)) return null;
  }
  options.sort((a, b) => b.value - a.value || a.codes.length - b.codes.length || (a.id < b.id ? -1 : 1));
  // rest[i][k]: the best total of k items from i on, ignoring space. An upper bound.
  const { maxGrowOuts, maxGuests } = library.rules;
  const suffix = options.map((_, i) => {
    const sums = [0];
    for (const option of options.slice(i)) sums.push(sums[sums.length - 1] + option.value);
    return sums;
  });
  const free = new Map(library.plots.map((plot) => [plot.code, plot.areaM2]));
  let best = { value: 0, entries: [] };
  let nodes = 0;
  const chosen = [];
  const search = (i, value, guests) => {
    nodes += 1;
    if (value > best.value) best = { value, entries: chosen.map((entry) => ({ ...entry })) };
    if (i === options.length || chosen.length >= maxGrowOuts || nodes > NODE_LIMIT) return;
    const room = Math.min(maxGrowOuts - chosen.length, options.length - i);
    if (value + suffix[i][room] <= best.value) return;
    const item = options[i];
    if (!item.guest || guests < maxGuests) {
      for (const code of item.codes) {
        if (free.get(code) + 1e-9 < item.area) continue;
        const entry = { id: item.id, species: item.species, plot: code, guest: !!item.guest };
        if (chosen.some((other) => clash(library, plots, entry, other))) continue;
        chosen.push(entry);
        free.set(code, free.get(code) - item.area);
        search(i + 1, value + item.value, guests + (item.guest ? 1 : 0));
        free.set(code, free.get(code) + item.area);
        chosen.pop();
      }
    }
    search(i + 1, value, guests);
  };
  search(0, 0, 0);
  const placed = new Set(best.entries.map((entry) => entry.id));
  for (const id of forced) if (!placed.has(id)) return null;
  return { entries: best.entries, value: best.value - forced.size * 1e6, exact: nodes <= NODE_LIMIT };
}

/** A plain reason why a variety was left out of a library's plan. */
export function whyNot(library, item, entries) {
  const crop = cropOf(item.species);
  const refusals = library.plots.map((plot) => plotRefusal(library, plot, item.species));
  if (refusals.every(Boolean)) return refusals[0];
  const plots = new Map(library.plots.map((plot) => [plot.code, plot]));
  const rival = entries.find((entry) => entry.species === item.species);
  if (rival) {
    const open = library.plots.filter((plot, i) => !refusals[i]
      && !entries.some((entry) => clash(library, plots, { species: item.species, plot: plot.code }, entry)));
    if (!open.length) return `another ${crop.name.toLowerCase()} is planned within ${Math.round(crop.isolationM)} m`;
  }
  if (entries.length >= library.rules.maxGrowOuts) return `the season's limit of ${library.rules.maxGrowOuts} is reached`;
  if (item.guest && entries.filter((entry) => entry.guest).length >= library.rules.maxGuests) return `the limit of ${library.rules.maxGuests} for other libraries is reached`;
  return "no plot has enough space left";
}

/**
 * Check a plan against one library's rules. This is the only judge of a plan: people,
 * scripts, models and other sites may propose one, and it is refused here if it is wrong.
 * Returns { ok, problems, clearances }.
 */
export function checkPlan(library, entries) {
  const problems = [];
  const clearances = [];
  const plots = new Map(library.plots.map((plot) => [plot.code, plot]));
  const used = new Map();
  const seen = new Set();
  const sound = [];
  for (const entry of entries) {
    const plot = plots.get(entry.plot);
    if (seen.has(entry.id)) problems.push(`${entry.id} is planned twice`);
    seen.add(entry.id);
    if (!plot) { problems.push(`${entry.id}: there is no plot ${String(entry.plot).slice(0, 12)}`); continue; }
    let crop;
    try { crop = cropOf(entry.species); } catch (error) { problems.push(`${entry.id}: ${error.message}`); continue; }
    const refusal = plotRefusal(library, plot, entry.species);
    if (refusal) problems.push(`${entry.id}: ${refusal}`);
    used.set(plot.code, (used.get(plot.code) || 0) + crop.areaM2);
    sound.push({ ...entry, crop, at: plot });
  }
  for (const [code, area] of used) {
    const shared = sound.filter((entry) => entry.at.code === code).length > 1; // one crop alone is judged above
    if (shared && area > plots.get(code).areaM2 + 1e-9) problems.push(`plot ${code} needs ${Math.round(area * 10) / 10} m² and has ${plots.get(code).areaM2} m²`);
  }
  for (let i = 0; i < sound.length; i += 1) {
    for (let j = i + 1; j < sound.length; j += 1) {
      if (sound[i].species !== sound[j].species) continue;
      const gap = plotGap(sound[i].at, sound[j].at);
      const needed = sound[i].crop.isolationM;
      clearances.push({ a: sound[i].id, b: sound[j].id, gapM: Math.round(gap), neededM: Math.round(needed) });
      if (gap < needed) problems.push(`${sound[i].id} and ${sound[j].id} are both ${sound[i].crop.name.toLowerCase()} and ${Math.round(gap)} m apart, ${Math.round(needed)} m needed`);
    }
  }
  if (entries.length > library.rules.maxGrowOuts) problems.push(`${entries.length} grow-outs planned, the limit is ${library.rules.maxGrowOuts}`);
  const guests = entries.filter((entry) => entry.guest).length;
  if (guests > library.rules.maxGuests) problems.push(`${guests} guests planned, the limit is ${library.rules.maxGuests}`);
  return { ok: problems.length === 0, problems, clearances };
}
