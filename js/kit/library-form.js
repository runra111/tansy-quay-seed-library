// Turns the answers of the "Start a library" form into a library.json, or says what is wrong.
import { cropOf, SPECIES } from "../core/crops.js";
import { assess } from "../core/status.js";

export function slugOf(name) {
  return String(name).normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
}

function number(value, label, min, max) {
  const n = Number(String(value).trim().replace(",", "."));
  if (String(value).trim() === "" || !Number.isFinite(n) || n < min || n > max) throw new Error(`${label} must be a number from ${min} to ${max}.`);
  return n;
}

function words(value, label, max) {
  const text = String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) throw new Error(`${label} is empty.`);
  if (text.length > max) throw new Error(`${label} is longer than ${max} characters.`);
  return text;
}

export function libraryFrom(form) {
  const name = words(form.name, "The library's name", 60);
  const slug = slugOf(name);
  if (slug.length < 3) throw new Error("The library's name needs at least three Latin letters or digits, for its address.");
  const season = number(form.season, "The season", 2020, 2100);
  const plots = form.plots.map((plot, i) => ({
    code: words(plot.code, `The code of plot ${i + 1}`, 12),
    x: number(plot.x, `Metres east of plot ${i + 1}`, -20000, 20000),
    y: number(plot.y, `Metres north of plot ${i + 1}`, -20000, 20000),
    areaM2: number(plot.areaM2, `The area of plot ${i + 1}`, 1, 100000),
    note: words(plot.note || plot.code, `The note of plot ${i + 1}`, 60),
  }));
  if (!plots.length) throw new Error("Add at least one plot.");
  if (new Set(plots.map((plot) => plot.code)).size !== plots.length) throw new Error("Two plots have the same code.");
  const ids = new Set();
  const collection = form.lots.map((lot, i) => {
    const label = `variety ${i + 1}`;
    const title = words(lot.name, `The name of ${label}`, 60);
    if (!SPECIES.includes(lot.species)) throw new Error(`Choose the crop of ${label}.`);
    const id = `${slug.slice(0, 20)}-${slugOf(title) || i + 1}`.slice(0, 60);
    if (ids.has(id)) throw new Error(`Two varieties are called ${title}.`);
    ids.add(id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(lot.date) || Number.isNaN(Date.parse(lot.date))) throw new Error(`Enter the date of the last germination test of ${title}.`);
    return {
      id, name: title, species: lot.species,
      seeds: Math.round(number(lot.seeds, `The number of seeds of ${title}`, 1, 10000000)),
      initial: number(lot.initial, `The first germination of ${title}`, 1, 100) / 100,
      test: { date: lot.date, germination: number(lot.germination, `The last germination test of ${title}`, 1, 100) / 100 },
      store: { moisture: number(lot.moisture, `The seed moisture of ${title}`, 3, 20), celsius: number(lot.celsius, `The storage temperature of ${title}`, -25, 40) },
    };
  });
  if (!collection.length) throw new Error("Add at least one variety.");
  const library = {
    slug,
    network: `${slug.replace(/-/g, "_")}${/seed_library$/.test(slug.replace(/-/g, "_")) ? "" : "_seed_library"}`,
    name,
    place: words(form.place, "The place", 120),
    season,
    position: { eastKm: number(form.eastKm, "Kilometres east", -20000, 20000), northKm: number(form.northKm, "Kilometres north", -20000, 20000) },
    sharesPlotPositions: !!form.sharesPlotPositions,
    rules: { maxGrowOuts: Math.round(number(form.maxGrowOuts, "Grow-outs in a season", 1, 40)), maxGuests: Math.round(number(form.maxGuests, "Guests in a season", 0, 40)), refuses: [] },
    plots,
    outside: [],
    collection,
  };
  return library;
}

/** What the new library's records say, in one line per variety. */
export function preview(library) {
  return library.collection.map((lot) => {
    const row = assess(lot, library.season);
    return `${lot.name}: ${row.status.replace("-", " ")}, ${Math.round(row.germination * 100)}% alive, ${row.living} living seeds, ${row.needed} needed (${cropOf(lot.species).name.toLowerCase()})`;
  });
}
