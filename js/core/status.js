// What a stored seed lot needs this season. Plain arithmetic, no model.
import { cropOf, REGENERATE_AT, seedsNeeded } from "./crops.js";
import { germinationOn } from "./viability.js";

/** The planning date in a season: seed is sown in spring. */
export function sowingDate(season) {
  return `${season}-04-01`;
}

// One last-chance variety outranks any nine that are only due.
export const PRIORITY = { "last-chance": 100, due: 10, "can-wait": 0, "too-late": 0 };

/**
 * Forecast one lot for a season.
 *
 * - too-late: fewer living seeds are left than the smallest safe planting needs.
 * - last-chance: enough this season, not enough next season.
 * - due: germination has fallen to 85% of its initial value (FAO/IPGRI 1994).
 * - can-wait: none of these.
 */
export function assess(lot, season) {
  const crop = cropOf(lot.species);
  const now = germinationOn(lot, crop, sowingDate(season));
  const next = germinationOn(lot, crop, sowingDate(season + 1));
  const needed = seedsNeeded(lot.species);
  const living = Math.floor(lot.seeds * now);
  const livingNext = Math.floor(lot.seeds * next);
  let status = "can-wait";
  if (living < needed) status = "too-late";
  else if (livingNext < needed) status = "last-chance";
  else if (now <= REGENERATE_AT * lot.initial) status = "due";
  return { id: lot.id, name: lot.name, species: lot.species, status, germination: now, germinationNext: next, living, livingNext, needed };
}

/** The last season in which a lot can still be regrown, or null when it is already too late. */
export function lastGoodSeason(lot, season, horizon = 60) {
  if (assess(lot, season).status === "too-late") return null;
  for (let year = season; year < season + horizon; year += 1) {
    if (assess(lot, year).status === "last-chance") return year;
  }
  return season + horizon;
}

/** Everything a library must regrow this season, most urgent first. */
export function dueList(library, season = library.season) {
  const rows = [];
  for (const lot of library.collection) {
    const row = assess(lot, season);
    if (PRIORITY[row.status] > 0) rows.push(row);
  }
  return rows.sort((a, b) => PRIORITY[b.status] - PRIORITY[a.status] || a.germination - b.germination || (a.id < b.id ? -1 : 1));
}
