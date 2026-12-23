// The state of this page: the library's own desk, the draft season plan, and the signed
// season book. The page's buttons and the agents' actions call the same methods.
import { SeedDesk } from "../core/desk.js";
import { seasonRound } from "../core/round.js";
import { assess, dueList, lastGoodSeason } from "../core/status.js";
import { PeerLink } from "./peer-link.js";

export const HOME = "home";

export class Season {
  constructor(library, partners, storage = null) {
    this.library = library;
    this.desk = new SeedDesk(library);
    this.partners = partners.map((partner) => ({ ...partner, added: false }));
    this.storage = storage;
    this.version = 1;
    this.draft = this.alone();
    this.round = null;
    this.running = null;
    this.calls = [];
    this.listeners = new Set();
    this.engine = null;
    this.book = this.readBook();
  }

  /** What this library would grow with nobody's help. */
  alone() {
    return this.desk.offer_grow_outs({ requests: [] }).entries;
  }

  changed(what, detail) {
    for (const listener of this.listeners) listener(what, detail);
  }

  bump(entries) {
    this.draft = entries;
    this.version += 1;
    this.changed("draft");
  }

  lot(id) { return this.library.collection.find((lot) => lot.id === id) || null; }

  /** Name, species and status of a variety, ours or one learned in the round. */
  about(id) {
    const lot = this.lot(id);
    if (lot) return { name: lot.name, species: lot.species, owner: HOME, status: assess(lot, this.library.season).status };
    const item = this.round?.items.find((row) => row.id === id);
    return item ? { name: item.name, species: item.species, owner: item.owner, status: item.status } : null;
  }

  forecast(id, year) {
    const lot = this.lot(id);
    if (!lot) return { ok: false, reason: "This library holds no such variety." };
    const row = assess(lot, year);
    return {
      ok: true, id, name: lot.name, species: lot.species, year, germination: Math.round(row.germination * 1000) / 1000,
      living_seeds: row.living, seeds_needed: row.needed, last_good_season: lastGoodSeason(lot, this.library.season),
    };
  }

  state() {
    const describe = (entries, key) => entries.map((entry) => ({ ...entry, name: this.about(entry.id)?.name || entry.id, library: this.labelOf(key) }));
    const plan = this.round ? Object.entries(this.round.plan).filter(([key]) => key !== HOME).flatMap(([key, entries]) => describe(entries, key)) : [];
    return {
      version: this.version,
      season: this.library.season,
      agreed_with: this.round ? Object.keys(this.round.plan).filter((key) => key !== HOME).map((key) => this.labelOf(key)) : [],
      here: describe(this.draft, HOME),
      elsewhere: plan,
      without_a_place: this.leftOver().map((id) => ({ id, name: this.about(id)?.name || id })),
      signed: !!this.book,
    };
  }

  leftOver() {
    if (this.round) return this.round.left.map((row) => row.id);
    const placed = new Set(this.draft.map((entry) => entry.id));
    return dueList(this.library).filter((row) => !placed.has(row.id)).map((row) => row.id);
  }

  labelOf(key) {
    if (key === HOME) return this.library.name;
    return this.round?.cards[key]?.library || this.partners.find((partner) => partner.url === key)?.name || key;
  }

  /** Put one variety in a plot. The checker decides, whoever proposes it. */
  draftPlanting(id, plot) {
    const info = this.about(id);
    if (!info) return { ok: false, reason: "No variety with that id is known on this page." };
    const entries = this.draft.filter((entry) => entry.id !== id);
    entries.push({ id, species: info.species, plot, guest: info.owner !== HOME });
    const check = this.desk.check_plan({ entries: entries.map(({ id: key, species, plot: code }) => ({ id: key, species, plot: code })) });
    if (!check.ok) return { ok: false, reason: check.problems.join("; "), clearances: check.clearances };
    if (this.round) {
      const others = Object.entries(this.round.plan).some(([key, list]) => key !== HOME && list.some((entry) => entry.id === id));
      if (others) return { ok: false, reason: "Another library already grows it in this plan. Run the season round again to change that." };
      this.round.plan[HOME] = entries;
      this.round.left = this.round.left.filter((row) => row.id !== id);
    }
    this.bump(entries);
    return { ok: true, version: this.version, plan: entries };
  }

  addPartner(url, name) {
    if (this.partners.some((partner) => partner.url === url)) return false;
    this.partners.push({ url, name, added: true });
    this.changed("partners");
    return true;
  }

  /** Contact each partner, after the visitor's yes, and run the season round with those that answer. */
  async runRound() {
    if (this.running) return this.running;
    this.running = this.doRound();
    try { return await this.running; } finally { this.running = null; this.changed("round-end"); }
  }

  async doRound() {
    if (!this.engine) throw new Error("The agent runtime has not started, so other libraries cannot be contacted.");
    this.calls = [];
    this.changed("round-start");
    const note = (call) => { this.calls.push(call); this.changed("call", call); };
    const links = [];
    const missing = [];
    for (const partner of this.partners) {
      const link = new PeerLink({ engine: this.engine, url: partner.url, label: partner.name, onCall: note });
      try {
        this.changed("contacting", link.label);
        await link.open("Read its agent files, ask which varieties it must regrow and what it could grow. Sends ids, species and urgency of varieties. No model is used.");
        links.push(link);
      } catch (error) {
        missing.push({ key: partner.url, name: partner.name, reason: error.message, declined: !!error.declined });
        this.changed("missing", missing[missing.length - 1]);
      }
    }
    const own = {
      key: HOME,
      due_list: async () => this.desk.get_due_list(),
      offer: async (args) => this.desk.offer_grow_outs(args),
      check: async (args) => this.desk.check_plan(args),
    };
    try {
      const before = this.alone();
      const result = await seasonRound([own, ...links], { onStep: (step) => this.changed("step", step) });
      result.missing = missing;
      result.aloneHere = before;
      this.round = result;
      this.bump(result.plan[HOME] || []);
      return result;
    } finally {
      for (const link of links) link.close();
    }
  }

  readBook() {
    try {
      const book = JSON.parse(this.storage?.getItem(this.bookKey()) || "null");
      return book && book.season === this.library.season && Array.isArray(book.here) ? book : null;
    } catch { return null; }
  }

  bookKey() { return `last-good-season:${this.library.slug}:book`; }

  signRefusal(expectedVersion) {
    if (this.book) return "The season book is already signed.";
    if (expectedVersion !== this.version) return `The plan has changed. It is now version ${this.version}.`;
    if (!this.draft.length) return "The plan is empty.";
    const check = this.desk.check_plan({ entries: this.draft.map(({ id, species, plot }) => ({ id, species, plot })) });
    return check.ok ? "" : check.problems.join("; ");
  }

  sign(expectedVersion) {
    const refusal = this.signRefusal(expectedVersion);
    if (refusal) return { ok: false, reason: refusal };
    const { here, elsewhere, season, without_a_place: left } = this.state();
    this.book = { season, signed: new Date().toISOString(), here, elsewhere, without_a_place: left };
    try { this.storage?.setItem(this.bookKey(), JSON.stringify(this.book)); } catch { /* the page still holds it */ }
    this.changed("book");
    return { ok: true, season, varieties: here.length };
  }

  eraseBook() {
    this.book = null;
    try { this.storage?.removeItem(this.bookKey()); } catch { /* nothing stored */ }
    this.changed("book");
  }
}
