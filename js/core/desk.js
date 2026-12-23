// The three questions a library answers for anyone who asks: what must be regrown, what
// it could grow, and whether a plan is sound. The page, the agents and the action bridge
// all call these functions, so every caller gets the same rules.
import { bestSet, checkPlan, whyNot } from "./planner.js";
import { dueList, lastGoodSeason } from "./status.js";
import { SPECIES } from "./crops.js";

const STATUSES = ["last-chance", "due"];
const text = (maxLength) => ({ type: "string", minLength: 1, maxLength });

const requestSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "species", "status"],
  properties: {
    id: { ...text(60), description: "The variety's id, from get_due_list." },
    species: { type: "string", enum: SPECIES, description: "Scientific name." },
    status: { type: "string", enum: STATUSES, description: "How urgent it is, from get_due_list." },
  },
};

const entrySchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "species", "plot"],
  properties: {
    id: text(60),
    species: { type: "string", enum: SPECIES },
    plot: { ...text(12), description: "Plot code at this library." },
    guest: { type: "boolean", description: "True when the variety belongs to another library." },
  },
};

/** Input and output shapes. Replies from other sites are checked against `output`. */
export const SCHEMAS = {
  get_due_list: {
    input: { type: "object", properties: {}, additionalProperties: false },
    output: {
      type: "object",
      additionalProperties: false,
      required: ["library", "slug", "season", "position", "varieties"],
      properties: {
        library: text(60),
        slug: text(40),
        season: { type: "integer", minimum: 2020, maximum: 2100 },
        position: {
          type: "object",
          additionalProperties: false,
          required: ["eastKm", "northKm", "reachM"],
          properties: {
            eastKm: { type: "number", minimum: -20000, maximum: 20000 },
            northKm: { type: "number", minimum: -20000, maximum: 20000 },
            reachM: { type: "number", minimum: 0, maximum: 50000 },
          },
        },
        varieties: {
          type: "array",
          maxItems: 60,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "name", "species", "status", "germination", "germinationNext", "living", "needed", "canBeRegrownUntil"],
            properties: {
              id: text(60),
              name: text(60),
              species: { type: "string", enum: SPECIES },
              status: { type: "string", enum: STATUSES },
              germination: { type: "number", minimum: 0, maximum: 1 },
              germinationNext: { type: "number", minimum: 0, maximum: 1 },
              living: { type: "integer", minimum: 0, maximum: 10000000 },
              needed: { type: "integer", minimum: 0, maximum: 100000 },
              canBeRegrownUntil: { type: "integer", minimum: 2020, maximum: 2200, description: "The last year in which it can still be regrown." },
            },
          },
        },
      },
    },
  },
  offer_grow_outs: {
    input: {
      type: "object",
      additionalProperties: false,
      required: ["requests"],
      properties: {
        requests: { type: "array", maxItems: 40, items: requestSchema, description: "Varieties of other libraries that need a place." },
        placedElsewhere: { type: "array", maxItems: 60, items: text(60), description: "Ids of this library's own varieties that another library has already taken." },
        must: { type: "array", maxItems: 4, items: text(60), description: "Ids that have to be in the answer, to test a swap." },
      },
    },
    output: {
      type: "object",
      additionalProperties: false,
      required: ["possible", "entries", "declined"],
      properties: {
        possible: { type: "boolean" },
        entries: { type: "array", maxItems: 60, items: { ...entrySchema, required: ["id", "species", "plot", "guest"] } },
        declined: {
          type: "array",
          maxItems: 100,
          items: { type: "object", additionalProperties: false, required: ["id", "reason"], properties: { id: text(60), reason: text(200) } },
        },
      },
    },
  },
  check_plan: {
    input: {
      type: "object",
      additionalProperties: false,
      required: ["entries"],
      properties: { entries: { type: "array", maxItems: 40, items: entrySchema, description: "What would grow at this library, one entry per variety." } },
    },
    output: {
      type: "object",
      additionalProperties: false,
      required: ["ok", "problems", "clearances", "plots"],
      properties: {
        ok: { type: "boolean" },
        problems: { type: "array", maxItems: 100, items: text(300) },
        clearances: {
          type: "array",
          maxItems: 400,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["a", "b", "gapM", "neededM"],
            properties: { a: text(60), b: text(60), gapM: { type: "number", minimum: 0, maximum: 100000 }, neededM: { type: "number", minimum: 0, maximum: 100000 } },
          },
        },
        plots: {
          type: "array",
          maxItems: 40,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["code", "areaM2"],
            properties: {
              code: text(12),
              areaM2: { type: "number", minimum: 0, maximum: 1000000 },
              x: { type: "number", minimum: -50000, maximum: 50000 },
              y: { type: "number", minimum: -50000, maximum: 50000 },
            },
          },
        },
      },
    },
  },
};

export const DESCRIPTIONS = {
  get_due_list: "Reads which varieties this seed library must regrow this season and why: species, status (last-chance means next season is too late), predicted germination now and next season, living seeds left, living seeds needed, and the last year it can still be regrown. Computed from its own store records. Changes nothing.",
  offer_grow_outs: "Asks this seed library what it could grow this season: its own due varieties plus the requests of other libraries, chosen by its own plots, isolation distances and limits. Returns the entries it could take, each with a plot, and a reason for each one it declines. It is an offer, not a promise, and changes nothing.",
  check_plan: "Checks a plan for this seed library's plots against isolation distances, plot space, outside plantings and the season's limits. Returns ok and the problems found. Changes nothing.",
};

/** What one library answers. `library` is its library.json. */
export class SeedDesk {
  constructor(library) {
    this.library = library;
  }

  get_due_list() {
    const { library } = this;
    const reachM = Math.max(0, ...library.plots.map((plot) => Math.hypot(plot.x, plot.y) + Math.sqrt(plot.areaM2 / Math.PI)));
    return {
      library: library.name,
      slug: library.slug,
      season: library.season,
      position: { eastKm: library.position.eastKm, northKm: library.position.northKm, reachM: Math.round(reachM) },
      varieties: dueList(library).map(({ id, name, species, status, germination, germinationNext, living, needed }) => ({
        id, name, species, status, germination: round(germination), germinationNext: round(germinationNext), living, needed,
        canBeRegrownUntil: lastGoodSeason(library.collection.find((lot) => lot.id === id), library.season),
      })),
    };
  }

  offer_grow_outs({ requests = [], placedElsewhere = [], must = [] }) {
    const away = new Set(placedElsewhere);
    const own = dueList(this.library).filter((row) => !away.has(row.id)).map((row) => ({ id: row.id, species: row.species, status: row.status, guest: false }));
    const ownIds = new Set(this.library.collection.map((lot) => lot.id));
    // An id that is already ours is never taken from a caller: our own records decide its status.
    const guests = [];
    for (const request of requests) {
      if (ownIds.has(request.id) || guests.some((guest) => guest.id === request.id)) continue;
      guests.push({ id: request.id, species: request.species, status: request.status, guest: true });
    }
    const items = [...own, ...guests];
    const result = bestSet(this.library, items, must);
    if (!result) return { possible: false, entries: [], declined: [] };
    const placed = new Set(result.entries.map((entry) => entry.id));
    const declined = items.filter((item) => !placed.has(item.id)).map((item) => ({ id: item.id, reason: whyNot(this.library, item, result.entries).slice(0, 200) }));
    return { possible: true, entries: result.entries, declined };
  }

  check_plan({ entries }) {
    const ownIds = new Set(this.library.collection.map((lot) => lot.id));
    // Whether a variety is a guest is decided here, not by the caller.
    const plan = entries.map((entry) => ({ ...entry, guest: !ownIds.has(entry.id) }));
    const result = checkPlan(this.library, plan);
    const used = new Set(plan.map((entry) => entry.plot));
    const plots = this.library.plots.filter((plot) => used.has(plot.code)).map((plot) => (this.library.sharesPlotPositions
      ? { code: plot.code, areaM2: plot.areaM2, x: plot.x, y: plot.y }
      : { code: plot.code, areaM2: plot.areaM2 }));
    return { ...result, problems: result.problems.map((line) => line.slice(0, 300)), plots };
  }
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}
