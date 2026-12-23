// The seed drawer: every variety as a tray of 100 seeds, at the year on the ruler.
import { cropOf } from "../core/crops.js";
import { assess, lastGoodSeason } from "../core/status.js";
import { el, percent } from "./dom.js";
import { deathOrder, randomFrom, seedMarkup } from "./seeds.js";

const PITCH = 11;
const YEARS = 18;

const VERDICTS = {
  "last-chance": "Last good season",
  due: "Due, can still wait",
  "can-wait": "Can wait",
  "too-late": "Too late to save here",
};

export class Trays {
  constructor(library, box) {
    this.library = library;
    this.trays = library.collection.map((lot) => this.tray(lot));
    box.style.setProperty("--trays", Math.min(7, this.trays.length));
    box.replaceChildren(...this.trays.map((tray) => tray.node));
    this.show(library.season);
  }

  tray(lot) {
    const crop = cropOf(lot.species);
    const random = randomFrom(`${lot.id}:turn`);
    const order = deathOrder(lot.id);
    let markup = "";
    for (let i = 0; i < 100; i += 1) {
      const x = 8 + (i % 10) * PITCH + (random() - 0.5) * 1.6;
      const y = 7 + Math.floor(i / 10) * PITCH + (random() - 0.5) * 1.6;
      markup += seedMarkup(crop.shape, { x, y, turn: Math.round((random() - 0.5) * 70), scale: 0.86, root: Math.floor(random() * 3) });
    }
    const holder = document.createElement("div");
    holder.innerHTML = `<svg viewBox="0 0 115 115" role="img"><title></title>${markup}</svg>`;
    const svg = holder.firstElementChild;
    const seeds = [...svg.querySelectorAll("g")];
    const alive = el("p", { class: "alive" });
    const need = el("p", { class: "need" });
    const verdict = el("p", { class: "verdict" });
    const node = el("article", { class: "tray" }, svg, el("div", { class: "label" },
      el("h3", {}, lot.name), el("p", { class: "crop" }, crop.name), alive, need, verdict));
    return { lot, svg, seeds, order, node, alive, need, verdict, last: lastGoodSeason(lot, this.library.season) };
  }

  show(year) {
    for (const tray of this.trays) {
      const row = assess(tray.lot, year);
      const living = Math.round(row.germination * 100);
      tray.seeds.forEach((seed, i) => seed.classList.toggle("dead", tray.order[i] >= living));
      tray.node.dataset.status = row.status;
      tray.svg.querySelector("title").textContent = `${living} of 100 seeds of ${tray.lot.name} would sprout in ${year}`;
      tray.alive.replaceChildren(percent(row.germination), el("small", {}, " alive"));
      tray.need.textContent = `${row.living.toLocaleString("en")} living, ${row.needed} needed`;
      const until = tray.last > this.library.season + 58 ? "" : (row.status === "due" || row.status === "can-wait") && tray.last ? `, until ${tray.last}` : "";
      tray.verdict.textContent = `${VERDICTS[row.status]}${until}`;
    }
  }

  static years(season) {
    return { first: season, last: season + YEARS };
  }
}
