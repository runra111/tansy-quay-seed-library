// The actions this page offers its own agents. Each one calls the same code as the page's
// buttons. Reads and the undoable draft run at once; contacting another library asks the
// visitor per site; signing the season book asks in a dialog first.
import { DESCRIPTIONS, SCHEMAS } from "../core/desk.js";
import { page } from "./page-season.js";

const NONE = { type: "object", properties: {}, additionalProperties: false };

export async function registerActions(actions) {
  const season = await page();
  const { library } = season;
  const ids = library.collection.map((lot) => lot.id);
  const plots = library.plots.map((plot) => plot.code);
  for (const name of Object.keys(SCHEMAS)) {
    actions.register({ name, description: DESCRIPTIONS[name], inputSchema: SCHEMAS[name].input, effect: "read", execute: (args) => season.desk[name](args) });
  }
  actions.register({
    name: "forecast_germination",
    description: "Reads the predicted germination of one stored variety in a given year, the living seeds left then, and the last season it can still be regrown. From the Ellis and Roberts viability equation. Changes nothing.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id", "year"],
      properties: {
        id: { type: "string", enum: ids, description: "Variety id." },
        year: { type: "integer", minimum: library.season, maximum: library.season + 60, description: "Calendar year." },
      },
    },
    effect: "read",
    execute: ({ id, year }) => season.forecast(id, year),
  });
  actions.register({
    name: "get_season_plan",
    description: "Reads the current season plan on this page: its version, what grows here and in which plot, what other libraries grow, and what has no place. Changes nothing.",
    inputSchema: NONE,
    effect: "read",
    execute: () => season.state(),
  });
  actions.register({
    name: "run_season_round",
    description: "Agrees a season plan with the other seed libraries by fixed rules, and shows it on the page. The visitor is asked before each library is contacted. Call it only when the visitor asks for a plan with the others. Returns the plan, what has no place, and any library that did not answer.",
    inputSchema: NONE,
    effect: "write",
    execute: async () => {
      const result = await season.runRound();
      return { ...season.state(), questions_asked: result.questions, not_reached: result.missing.map((row) => ({ library: row.name, reason: row.reason })) };
    },
  });
  actions.register({
    name: "draft_planting",
    description: "Puts one variety into one plot of this library's draft plan, or moves it there. The checker refuses it when a distance, space or limit is broken, and returns the reason. Call it only when the visitor asks for that change.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id", "plot"],
      properties: {
        id: { type: "string", minLength: 1, maxLength: 60, description: "Variety id, from get_due_list or get_season_plan." },
        plot: { type: "string", enum: plots, description: "Plot code at this library." },
      },
    },
    effect: "write",
    execute: ({ id, plot }) => season.draftPlanting(id, plot),
  });
  actions.register({
    name: "sign_season_plan",
    description: "Signs the current plan into this library's season book, where an agent cannot change it. The browser asks the visitor to confirm. Call it only when the visitor asks to sign or record the plan.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["expectedVersion"],
      properties: { expectedVersion: { type: "integer", minimum: 1, maximum: 1000000, description: "The version from the latest get_season_plan or run_season_round result." } },
    },
    effect: "irreversible",
    execute: ({ expectedVersion }) => season.sign(expectedVersion),
  });
}
