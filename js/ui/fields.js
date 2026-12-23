// Each library's ground as a map to scale. Rings show the distance a planting must keep
// from others of its species. Every position, distance and seed count is computed.
import { cropOf } from "../core/crops.js";
import { plotGap, plotRadius } from "../core/planner.js";
import { HOME } from "../agents/season.js";
import { el } from "./dom.js";
import { randomFrom, seedMarkup } from "./seeds.js";

const HALF = 1000; // metres from the middle to the edge of a map
const DISC = 92; // drawn size of a plot; real plots are only a few metres wide

/** The varieties in a plot as a handful of seeds, more seeds for more plants. */
function handful(entries, cx, cy) {
  const seeds = entries.flatMap((entry) => {
    const crop = cropOf(entry.species);
    return Array.from({ length: Math.max(3, Math.round(crop.plants / 25)) }, () => crop.shape);
  });
  const random = randomFrom(entries.map((entry) => entry.id).join());
  const spread = seeds.length > 1 ? (DISC - 27) / Math.sqrt(seeds.length) : 0;
  return seeds.map((shape, i) => {
    const angle = i * 2.39996;
    const away = spread * Math.sqrt(i + 0.35);
    return seedMarkup(shape, { x: cx + Math.cos(angle) * away, y: cy + Math.sin(angle) * away, turn: Math.round(random() * 360), scale: 5.4, root: null });
  }).join("");
}

const safe = (text) => String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function mapMarkup({ plots, entries, outside, about, blankPlots }) {
  const byCode = new Map(plots.map((plot) => [plot.code, plot]));
  let rings = "";
  const ringed = new Set();
  const ringNames = new Map();
  let lines = "";
  let discs = "";
  let words = "";
  for (const spot of outside || []) {
    const crop = cropOf(spot.species);
    rings += `<circle class="outside-ring" cx="${spot.x}" cy="${-spot.y}" r="${crop.isolationM}"/>`;
    discs += `<rect class="outside" x="${spot.x - 34}" y="${-spot.y - 34}" width="68" height="68"/>`;
    const right = spot.x > 200;
    words += `<text class="map-note halo" x="${spot.x + (right ? 40 : -40)}" y="${-spot.y + 104}" text-anchor="${right ? "end" : "start"}">${safe(spot.note)}</text>`;
  }
  for (const entry of entries) {
    const plot = byCode.get(entry.plot);
    if (!plot || !Number.isFinite(plot.x)) continue;
    const crop = cropOf(entry.species);
    if (crop.isolationM <= 60) continue;
    const r = crop.isolationM + plotRadius(plot);
    const group = `${plot.code} ${crop.isolationM}`;
    if (!ringed.has(entry.species)) {
      ringed.add(entry.species);
      ringNames.set(group, { plot, r, metres: Math.round(crop.isolationM), crops: [...(ringNames.get(group)?.crops || []), crop.name.toLowerCase()] });
    }
    rings += `<circle class="ring${entry.guest ? " guest" : ""}" cx="${plot.x}" cy="${-plot.y}" r="${(crop.isolationM + plotRadius(plot)).toFixed(0)}"/>`;
  }
  // Name each species' ring once, where the ring is inside the map.
  for (const { plot, r, metres, crops } of ringNames.values()) {
    const spot = [-90, 90, -45, 225, 45, 135, 0, 180].map((deg) => [plot.x + r * Math.cos((deg * Math.PI) / 180), -plot.y + r * Math.sin((deg * Math.PI) / 180)])
      .find(([x, y]) => Math.abs(x) < HALF - 270 && Math.abs(y) < HALF - 120
        && plots.every((other) => Math.abs(x - other.x) > 260 || Math.abs(y + other.y) > 190));
    if (spot) words += `<text class="map-text halo" x="${spot[0].toFixed(0)}" y="${(spot[1] + 20).toFixed(0)}" text-anchor="middle">${safe(crops.join(", "))} ${metres} m</text>`;
  }
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const a = byCode.get(entries[i].plot);
      const b = byCode.get(entries[j].plot);
      if (!a || !b || a === b || entries[i].species !== entries[j].species || !Number.isFinite(a.x) || !Number.isFinite(b.x)) continue;
      const crop = cropOf(entries[i].species);
      lines += `<line class="gap-line" x1="${a.x}" y1="${-a.y}" x2="${b.x}" y2="${-b.y}"/>`;
      words += `<text class="map-text halo" x="${(a.x + b.x) / 2}" y="${-(a.y + b.y) / 2 - 26}" text-anchor="middle">${Math.round(plotGap(a, b))} m apart</text>`;
    }
  }
  const shown = blankPlots ? plots : plots.filter((plot) => entries.some((entry) => entry.plot === plot.code));
  for (const plot of shown) {
    if (!Number.isFinite(plot.x)) continue;
    const here = entries.filter((entry) => entry.plot === plot.code);
    discs += `<circle class="plot-disc" cx="${plot.x}" cy="${-plot.y}" r="${DISC}"/>${handful(here, plot.x, -plot.y)}`;
    words += `<text class="map-text halo" x="${plot.x}" y="${-plot.y + DISC + 66}" text-anchor="middle">${safe(plot.code)}, ${plot.areaM2} m²</text>`;
  }
  const scale = `<g transform="translate(${-HALF + 50} ${HALF - 50})"><line class="gap-line" x1="0" y1="0" x2="500" y2="0"/><text class="map-note halo" x="0" y="-18">500 m</text></g>`;
  return `<svg viewBox="${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}" role="img"><title>${safe(about)}</title>${rings}${lines}${discs}${words}${scale}</svg>`;
}

function fromMarkup(markup) {
  const holder = document.createElement("div");
  holder.innerHTML = markup;
  return holder.firstElementChild;
}

function plantedList(season, entries, key) {
  if (!entries.length) return el("p", { class: "planted" }, "Nothing planned.");
  return el("ul", { class: "planted" }, entries.map((entry) => {
    const info = season.about(entry.id);
    const from = entry.guest && info ? `, from ${season.labelOf(info.owner)}` : "";
    return el("li", { class: entry.guest ? "guest-row" : "" }, el("span", {}, `${info?.name || entry.id}${from}`), el("span", {}, entry.plot));
  }));
}

export class Fields {
  constructor(season, box) {
    this.season = season;
    this.box = box;
    this.live = new Map(); // what a running round has said so far, by library
    this.states = new Map();
    this.render();
  }

  render() {
    const { season } = this;
    const home = this.panel(season.library.name, "our plots", fromMarkup(mapMarkup({
      plots: season.library.plots, entries: season.draft, outside: season.library.outside, blankPlots: true,
      about: `Map of ${season.library.plots.length} plots with ${season.draft.length} plantings`,
    })), plantedList(season, season.draft, HOME));
    const others = season.partners.map((partner) => this.partner(partner));
    this.box.replaceChildren(home, ...others);
  }

  panel(name, note, ground, below) {
    const figure = ground.tagName === "svg" ? el("div", { class: "ground" }, ground) : ground;
    return el("article", { class: "field" }, el("div", { class: "field-title" }, el("h3", {}, name), el("span", {}, note)), figure, below || "");
  }

  partner(partner) {
    const { season } = this;
    const round = season.round;
    const key = this.keyOf(partner);
    const missing = this.states.get(key) || round?.missing?.find((row) => row.key === partner.url) || round?.failed?.find((row) => row.key === key);
    const entries = round?.plan[key];
    const name = round?.cards[key]?.library || partner.name;
    const folder = new URL("./", partner.url);
    const host = el("a", { href: folder.href }, `${folder.host}${folder.pathname.replace(/\/$/, "")}`);
    if (!entries) {
      const text = missing ? `Not in this plan: ${missing.reason}.` : "Not asked yet. This page knows only the address of this library.";
      return this.panel(name, host, el("div", { class: "ground blank" }, el("p", {}, text)));
    }
    const check = round.checks[key];
    const plots = check?.plots || [];
    let ground;
    if (plots.length && plots.every((plot) => Number.isFinite(plot.x))) {
      ground = fromMarkup(mapMarkup({ plots, entries, about: `Map of the ${plots.length} plots ${partner.name} would use` }));
    } else {
      const rows = plots.map((plot) => {
        const here = entries.filter((entry) => entry.plot === plot.code);
        const icon = fromMarkup(`<svg viewBox="-100 -100 200 200" aria-hidden="true"><circle class="plot-disc" r="98"/>${handful(here, 0, 0)}</svg>`);
        return el("li", {}, icon, el("span", {}, `${plot.code}, ${plot.areaM2} m²`));
      });
      const gaps = (check?.clearances || []).slice(0, 3).map((gap) => this.gapBar(gap));
      ground = el("div", { class: "ground hidden-map" }, el("ul", {}, rows), gaps, el("p", {}, "This library keeps its plot positions to itself. It checked the distances on its own site."));
    }
    return this.panel(name, host, ground, plantedList(season, entries, key));
  }

  /** The distance between two plantings, drawn against the distance they need. */
  gapBar({ a, b, gapM, neededM }) {
    const { season } = this;
    const longest = Math.max(gapM, neededM);
    const bar = fromMarkup(`<svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"><rect class="gap-needed" width="${(neededM / longest) * 100}" height="12"/><rect class="gap-line-bar" y="4.6" width="${(gapM / longest) * 100}" height="2.8"/></svg>`);
    return el("div", { class: "gap" }, bar, el("p", {}, `${season.about(a)?.name || a} and ${season.about(b)?.name || b}: ${gapM} m apart, at least ${neededM} m needed`));
  }

  keyOf(partner) {
    const url = new URL(partner.url);
    return `${new URL("./", url).href.replace(/\/$/, "")}/${decodeURIComponent(url.pathname.split("/").pop())}`;
  }
}
