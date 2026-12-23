import { cropOf, CROPS } from "../core/crops.js";
import { assess } from "../core/status.js";
import { HOME } from "../agents/season.js";
import { page } from "../agents/page-season.js";
import { plainLine } from "../agents/peer-link.js";
import { Asks } from "./asks.js";
import { Chat } from "./chat.js";
import { $, el, listWords, NUMBERS } from "./dom.js";
import { Fields } from "./fields.js";
import { seedMarkup } from "./seeds.js";
import { Trays } from "./trays.js";

const QUESTIONS = {
  open: "opened its agent files and action bridge",
  get_due_list: "asked what must be regrown",
  offer_grow_outs: "asked what it could grow",
  check_plan: "asked it to check its part of the plan",
};
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

class Page {
  constructor(season) {
    this.season = season;
    this.trays = new Trays(season.library, $("#trays"));
    this.fields = new Fields(season, $("#fields"));
    this.asks = new Asks(season);
    this.chat = new Chat(season, this.asks.hooks());
    this.header();
    this.year();
    this.controls();
    this.crops();
    season.listeners.add((what, detail) => this.heard(what, detail));
    this.outcome();
    this.tryOptions();
    this.showBook();
    this.outsideCaller();
  }

  /** The demo's fourth site, which is not a library. */
  async outsideCaller() {
    try {
      const { garden } = await (await fetch("kit.json")).json();
      $("#garden-link").href = new URL(garden.url).href;
      $("#garden-note").hidden = false;
    } catch { /* the note stays hidden */ }
  }

  header() {
    const { library } = this.season;
    document.title = `${library.name}, Last Good Season`;
    $("#library-name").textContent = library.name;
    $("#library-place").textContent = library.place;
    $("#network-link").href = `${library.network}.network.json`;
    for (const node of document.querySelectorAll(".season-year")) node.textContent = library.season;
    const last = library.collection.filter((lot) => assess(lot, library.season).status === "last-chance").length;
    const total = library.collection.length;
    $("#headline").textContent = last
      ? `${NUMBERS[last] || last} of ${(NUMBERS[total] || String(total)).toLowerCase()} varieties here ${last === 1 ? "has" : "have"} one good season left`
      : "Every variety here can wait another season";
  }

  year() {
    const { first, last } = Trays.years(this.season.library.season);
    const slider = $("#year");
    slider.min = first;
    slider.max = last;
    slider.value = first;
    const show = () => {
      $("#year-out").textContent = slider.value;
      $("#year-big").textContent = slider.value;
      this.trays.show(Number(slider.value));
    };
    slider.addEventListener("input", show);
    show();
    const marks = [];
    for (let year = first; year <= last; year += 3) {
      const mark = el("span", {}, String(year));
      mark.style.left = `${((year - first) / (last - first)) * 100}%`;
      marks.push(mark);
    }
    $("#ticks").replaceChildren(...marks);
  }

  controls() {
    const { season } = this;
    const names = season.partners.map((partner) => partner.name.replace(/ Seed Library$/, ""));
    $("#run-round").textContent = names.length ? `Ask ${listWords(names)}` : "Ask the other libraries";
    const run = () => this.runRound();
    $("#run-round").addEventListener("click", run);
    $("#hero-ask").addEventListener("click", () => { $("#season").scrollIntoView(); $("#run-round").focus({ preventScroll: true }); run(); });
    $("#alone").addEventListener("click", () => { season.round = null; season.bump(season.alone()); $("#round-status").textContent = "This is what we would grow with nobody's help."; });
    $("#try").addEventListener("submit", (event) => {
      event.preventDefault();
      const result = season.draftPlanting($("#try-lot").value, $("#try-plot").value);
      $("#try-out").textContent = result.ok ? "The checker accepts it, and it is in the draft plan." : `Refused: ${this.named(result.reason)}.`;
    });
    $("#sign").addEventListener("click", async () => {
      const refusal = season.signRefusal(season.version);
      if (refusal) { $("#book-out").textContent = this.named(refusal); return; }
      if (await this.asks.confirmSign()) { season.sign(season.version); $("#book-out").textContent = "Signed."; }
    });
    $("#unsign").addEventListener("click", () => { season.eraseBook(); $("#book-out").textContent = "Erased."; });
    $("#save-plan").addEventListener("click", () => this.savePlan());
    $("#join").addEventListener("submit", (event) => { event.preventDefault(); this.join(); });
  }

  named(text) {
    let out = String(text);
    for (const row of [...this.season.library.collection, ...(this.season.round?.items || [])]) out = out.replaceAll(row.id, row.name);
    return out.replace(/\.$/, "");
  }

  async runRound() {
    if (this.season.running) return;
    const button = $("#run-round");
    button.disabled = true;
    try {
      const result = await this.season.runRound();
      const others = Object.keys(result.plan).filter((key) => key !== HOME).length;
      const lost = [...result.missing, ...result.failed.map((row) => ({ name: this.season.labelOf(row.key), reason: row.reason }))];
      const missing = lost.length ? ` ${lost.map((row) => `${row.name} is not in the plan: ${row.reason}.`).join(" ")}` : "";
      $("#round-status").textContent = others
        ? `Agreed with ${others} ${others === 1 ? "library" : "libraries"} after ${this.season.calls.filter((call) => call.question !== "open").length} questions to them. Every library checked its own part.${missing}`
        : `No other library took part, so the plan is still ours alone.${missing}`;
    } catch (error) {
      $("#round-status").textContent = `The round stopped: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  }

  heard(what, detail) {
    if (what === "round-start") {
      this.fields.states.clear();
      $("#calls").replaceChildren();
      $("#round-status").textContent = "Waiting for your answer on the first library.";
    } else if (what === "contacting") {
      $("#round-status").textContent = `Waiting for your answer about ${detail}.`;
    } else if (what === "call") {
      this.addCall(detail);
    } else if (what === "step") {
      const text = this.stepText(detail);
      if (text) $("#round-status").textContent = text;
    } else if (what === "draft" || what === "partners" || what === "round-end") {
      this.fields.render();
      this.outcome();
      this.tryOptions();
      this.showBook();
      $("#alone").hidden = !this.season.round;
    } else if (what === "book") this.showBook();
  }

  stepText(step) {
    const name = step.key ? this.season.labelOf(step.key) : "";
    if (step.type === "took") return `${name} takes ${listWords(step.ids.map((id) => this.season.about(id)?.name || id))}.`;
    if (step.type === "swapped") return `A swap makes room for ${this.season.about(step.id)?.name || step.id} at ${name}.`;
    return "";
  }

  addCall(call) {
    const partner = this.season.partners.find((row) => this.fields.keyOf(row) === call.url);
    const name = partner?.name || call.url;
    const row = el("li", {},
      el("div", { class: "line" },
        el("span", {}, `${this.season.library.name} ${call.question === "open" ? "" : `to ${name}: `}${call.question === "open" ? `opened the agent files and action bridge of ${name}` : QUESTIONS[call.question]}`),
        el("span", {}, call.error ? `failed: ${call.error}` : `${Math.max(1, Math.round(call.ms))} ms`)),
      el("details", {}, el("summary", {}, "Show what was sent and answered"),
        el("pre", { tabIndex: 0 }, `${call.url}\nSent: ${JSON.stringify(call.args, null, 1)}\n${call.error ? `Error: ${call.error}` : `Answered: ${JSON.stringify(call.reply, null, 1)}`}`)));
    $("#calls").append(row);
    $("#calls-count").textContent = `(${this.season.calls.length})`;
  }

  /** How many last-chance varieties are saved, alone and together. */
  outcome() {
    const { season } = this;
    const box = $("#outcome");
    const round = season.round;
    if (!round) { box.replaceChildren(); return; }
    const last = round.items.filter((item) => item.status === "last-chance");
    const placed = new Set(Object.values(round.plan).flat().map((entry) => entry.id));
    const alone = new Set(round.aloneIds);
    const beads = (saved) => el("div", { class: "beads" }, last.map((item) => {
      const bead = el("span", { class: `bead${saved.has(item.id) ? " saved" : ""}`, title: `${item.name}: ${saved.has(item.id) ? "regrown" : "lost"}` });
      bead.innerHTML = `<svg viewBox="-7 -7 14 14" aria-hidden="true">${seedMarkup(cropOf(item.species).shape, { scale: 1.1 })}</svg>`;
      return bead;
    }));
    const count = (saved) => last.filter((item) => saved.has(item.id)).length;
    const dueLeft = round.left.filter((row) => round.items.find((item) => item.id === row.id)?.status === "due");
    const lost = round.left.filter((row) => round.items.find((item) => item.id === row.id)?.status === "last-chance");
    box.replaceChildren(
      el("div", { class: "tally" }, el("p", {}, `Each library alone: ${count(alone)} of ${last.length} last-chance varieties regrown.`), beads(alone)),
      el("div", { class: "tally" }, el("p", {}, `Together: ${count(placed)} of ${last.length}.`), beads(placed)),
      el("p", { class: "wide" }, `${lost.length ? `Lost unless someone else joins: ${listWords(lost.map((row) => season.about(row.id)?.name || row.id))}. ` : ""}${dueLeft.length ? `Left for next season, still safe: ${listWords(dueLeft.map((row) => season.about(row.id)?.name || row.id))}.` : "Nothing else is waiting."}`),
    );
  }

  tryOptions() {
    const { season } = this;
    const keep = $("#try-lot").value;
    const rows = [...season.library.collection.map((lot) => ({ id: lot.id, name: lot.name }))];
    for (const item of season.round?.items || []) if (item.owner !== HOME) rows.push({ id: item.id, name: `${item.name} (${season.labelOf(item.owner).replace(/ Seed Library$/, "")})` });
    $("#try-lot").replaceChildren(...rows.map((row) => el("option", { value: row.id }, row.name)));
    if (rows.some((row) => row.id === keep)) $("#try-lot").value = keep;
    if (!$("#try-plot").options.length) $("#try-plot").replaceChildren(...season.library.plots.map((plot) => el("option", { value: plot.code }, `${plot.code}, ${plot.areaM2} m²`)));
  }

  showBook() {
    const { book } = this.season;
    $("#sign").hidden = !!book;
    $("#unsign").hidden = !book;
    $("#book-text").textContent = book
      ? `Signed on ${book.signed.slice(0, 10)} for ${book.season}: ${listWords(book.here.map((entry) => `${entry.name} in ${entry.plot}`))}.`
      : "Sign the plan when you are happy with it. It is kept in this browser only.";
  }

  savePlan() {
    const file = new Blob([JSON.stringify(this.season.state(), null, 2)], { type: "application/json" });
    const link = el("a", { href: URL.createObjectURL(file), download: `season-plan-${this.season.library.season}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  join() {
    const out = $("#join-out");
    let url;
    try { url = new URL($("#join-url").value.trim()); } catch { out.textContent = "Enter the full address, such as https://example.org/library/network_name."; return; }
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) { out.textContent = "The address must start with https."; return; }
    const network = decodeURIComponent(url.pathname.split("/").pop());
    if (!/^[A-Za-z0-9_.-]{1,80}$/.test(network) || /\.(json|html)$/.test(network)) { out.textContent = "The address must end in the library's network name, not a file."; return; }
    if (url.href.startsWith(`${this.season.engine?.top?.base}/`) && network === this.season.library.network) { out.textContent = "That is this library."; return; }
    const name = plainLine(network.replace(/[_-]+/g, " "), 60);
    out.textContent = this.season.addPartner(`${url.origin}${url.pathname}`, name)
      ? "Added. Nothing has been contacted yet. You are asked when the next round starts."
      : "That library is already in the round.";
  }

  crops() {
    const head = ["Crop", "KE", "CW", "CH", "CQ", "Constants from", "Isolation", "Plants", "Space assumed"];
    const rows = Object.entries(CROPS).map(([species, crop]) => el("tr", {},
      el("th", { scope: "row" }, `${crop.name} (${species})`),
      ...[crop.KE, crop.CW, crop.CH, crop.CQ].map((value) => el("td", { class: "num" }, String(value))),
      el("td", {}, crop.constantsFrom),
      el("td", { class: "num" }, `${crop.isolationFeet} ft, ${Math.round(crop.isolationM)} m`),
      el("td", { class: "num" }, String(crop.plants)),
      el("td", { class: "num" }, `${crop.areaM2} m²`)));
    $("#crop-table").append(el("thead", {}, el("tr", {}, head.map((text, i) => el("th", { scope: "col", class: [1, 2, 3, 4, 6, 7, 8].includes(i) ? "num" : "" }, text)))), el("tbody", {}, rows));
  }
}

async function start() {
  let season;
  try { season = await page(); } catch (error) {
    $("#headline").textContent = "The seed records could not be read";
    $(".intro").textContent = `${error.message} Reload the page to try again.`;
    return;
  }
  const view = new Page(season);
  window.lastGoodSeason = { season, chat: view.chat };
  try { await view.chat.start(); } catch (error) {
    $("#mode").textContent = `The agent runtime could not start: ${error.message} The collection and our own plan still work.`;
    $("#run-round").disabled = true;
    $("#hero-ask").disabled = true;
  }
  document.documentElement.dataset.ready = "yes";
}

start();
