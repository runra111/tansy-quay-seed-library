// The chat panel. It runs the published agent network in this browser through the runtime,
// shows each step as it happens, and says what is answering.
import { readSettings, startEngine } from "../agents/assistant.js";
import { sampleQueries } from "../agents/publish.js";
import { answerNodes, el, $ } from "./dom.js";

const NAMES = {
  seed_librarian: "Front desk", collection_keeper: "Collection keeper", plot_planner: "Plot planner",
  garden_helper: "Garden helper", plot_checker: "Plot checker",
};
const TOOLS = {
  website_get_due_list: "reads what must be regrown",
  website_offer_grow_outs: "works out what the plots can take",
  website_check_plan: "has a planting checked",
  website_forecast_germination: "forecasts germination",
  website_get_season_plan: "reads the season plan",
  website_run_season_round: "runs the season round with the other libraries",
  website_draft_planting: "puts a planting in the draft",
  website_sign_season_plan: "asks to sign the season plan",
  website_find_seed_to_grow: "asks the libraries which varieties need a place",
  website_check_our_plot: "checks the garden plot",
  plot_checker: "asks the plot checker",
  collection_keeper: "asks the collection keeper",
  plot_planner: "asks the plot planner",
  guest_library: "asks a library at an address you give",
};

export class Chat {
  constructor(season, asks, queries = sampleQueries(season.partners)) {
    this.season = season;
    this.queries = queries;
    this.asks = asks;
    this.settings = null;
    this.busy = false;
    this.consent = new Map();
    this.list = $("#messages");
  }

  async start() {
    this.engine = await startEngine({ settings: null, asks: this.asks, consent: this.consent });
    this.season.engine = this.engine;
    this.showMode();
    $("#set-router").value = this.engine.top.manifest.llm_router.byok_router || "";
    $("#set-model").value = this.engine.top.network.config.llm_config?.model_name || "";
    $("#chat-form").addEventListener("submit", (event) => { event.preventDefault(); this.send($("#ask").value); });
    $("#ask").addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); this.send($("#ask").value); }
    });
    $("#model-form").addEventListener("submit", (event) => { event.preventDefault(); this.applySettings(); });
    $("#set-clear").addEventListener("click", () => this.clearSettings());
    $("#suggestions").replaceChildren(...this.queries.map((text) => el("button", { type: "button", onclick: () => this.send(text) }, text)));
    this.say("bot", this.season.draft ? "Ask which varieties must be regrown, what another library could grow for us, or for a season plan." : "Ask what our plot could do for a seed library.", { source: this.sourceName() });
    this.loadRecordings();
  }

  sourceName() { return this.settings ? `Live: ${this.settings.model}` : "Live: fixed script, no language model"; }

  showMode() {
    $("#mode").textContent = this.settings
      ? `Answering now: ${this.settings.model} at ${new URL(this.settings.router).host}, with your key. A model can word a fact wrongly. The numbers and plans on this page come from code.`
      : "Answering now: a fixed script, not a language model. It chooses the tools by simple rules. The agents, the calls to other sites and the numbers are live. Add your own model below for open questions.";
    $("#set-clear").hidden = !this.settings;
  }

  async applySettings() {
    const out = $("#set-out");
    try {
      const settings = readSettings({ router: $("#set-router").value, model: $("#set-model").value, key: $("#set-key").value });
      out.textContent = "Starting…";
      await this.restart(settings);
      $("#set-key").value = "";
      out.textContent = "Your model answers from now on. The key is held in memory only.";
    } catch (error) { out.textContent = error.message; }
  }

  async clearSettings() {
    await this.restart(null);
    $("#set-out").textContent = "The key is forgotten. The fixed script answers again.";
  }

  async restart(settings) {
    const engine = await startEngine({ settings, asks: this.asks, consent: this.consent });
    this.settings = settings;
    this.engine = engine;
    this.season.engine = engine;
    this.showMode();
  }

  say(who, text, { source = "", steps = null } = {}) {
    const node = el("li", { class: `msg ${who}` }, source ? el("span", { class: "source" }, source) : "", steps || "", ...answerNodes(text));
    this.list.append(node);
    this.list.scrollTop = this.list.scrollHeight;
    return node;
  }

  static stepText(event, ownHost, partnerName) {
    const who = event.source?.origin && event.source.origin !== ownHost ? `${partnerName(event.source)}, ${NAMES[event.source.agent] || event.source.agent}` : (NAMES[event.source?.agent] || event.source?.agent || "Agent");
    const name = event.tool?.name || "";
    if (event.tool?.kind === "remote network") return `${who} contacts another library: ${name}`;
    return `${who} ${TOOLS[name] || `uses ${name}`}`;
  }

  async send(text) {
    const question = String(text || "").trim();
    if (!question || this.busy || !this.engine) return;
    this.busy = true;
    const button = $("#chat-form button");
    button.disabled = true;
    $("#ask").value = "";
    this.say("you", question);
    const steps = el("ol", { class: "steps" });
    const answer = el("p", {}, "Working…");
    const node = el("li", { class: "msg bot" }, el("span", { class: "source" }, this.sourceName()), steps, answer);
    this.list.append(node);
    this.log = [];
    let streamed = "";
    let final = "";
    const started = performance.now();
    const depth = new Map();
    const rows = new Map();
    const ownHost = this.engine.top.base.replace(/^https?:\/\//, "").split("/")[0];
    const nameOf = (source) => this.season.partners.find((partner) => partner.url.endsWith(`/${source.network}`))?.name || source.network;
    try {
      for await (const event of this.engine.streamTurn(question)) {
        if (event.type !== "agent.output.delta") this.log.push({ at: Math.round(performance.now() - started), type: event.type, source: event.source, tool: event.tool, error: event.error, preview: event.resultPreview });
        if (event.type === "tool.started") {
          const level = (depth.get(event.source?.invocationId) ?? 0);
          const other = event.source?.network !== this.engine.top.network.name;
          const row = el("li", { class: other || event.tool.kind === "remote network" ? "away" : "" }, Chat.stepText(event, other ? "" : ownHost, nameOf));
          row.style.setProperty("--depth", level);
          rows.set(event.id, row);
          steps.append(row);
          this.lastLevel = level;
        } else if (event.type === "agent.started") {
          if (event.source && !depth.has(event.source.invocationId)) depth.set(event.source.invocationId, depth.size ? (this.lastLevel ?? 0) + 1 : 0);
        } else if (event.type === "tool.failed") {
          rows.get(event.id)?.classList.add("failed");
        } else if (event.type === "agent.output.delta" && event.visibility === "user") {
          streamed += event.delta;
          answer.textContent = streamed;
        } else if (event.type === "turn.completed") {
          const text = event.result.text || "The agents gave no answer.";
          final = text;
          answer.replaceWith(...answerNodes(text));
        }
        this.list.scrollTop = this.list.scrollHeight;
      }
      this.last = { question, seconds: Math.round((performance.now() - started) / 100) / 10, events: this.log, answer: final, steps: [...steps.children].map((row) => ({ text: row.textContent, depth: Number(row.style.getPropertyValue("--depth")), away: row.classList.contains("away"), failed: row.classList.contains("failed") })) };
    } catch (error) {
      node.classList.add("error");
      answer.textContent = error.message || "The agents stopped with an error.";
      this.last = { question, error: error.message, events: this.log };
    } finally {
      this.busy = false;
      button.disabled = false;
      this.list.scrollTop = this.list.scrollHeight;
    }
  }

  /** Real conversations saved earlier with a language model. Always labelled as recorded. */
  async loadRecordings() {
    const note = $("#recorded-note");
    if (!note) return;
    try {
      const response = await fetch("recordings.json");
      if (!response.ok) throw new Error("none");
      const file = await response.json();
      if (!file.conversations.length) throw new Error("none");
      note.textContent = `Saved on ${file.recorded} with a small open language model, run on one computer against the demo sites. Each reply names the model. They are not live and not corrected.`;
      $("#recorded-list").replaceChildren(...file.conversations.map((item) => el("button", { type: "button", onclick: () => this.playRecording(file, item) }, item.question)));
    } catch {
      $(".recorded").hidden = true;
    }
  }

  playRecording(file, item) {
    const question = this.say("you", item.question, { source: "Recorded question" });
    const steps = el("ol", { class: "steps" }, item.steps.map((step) => {
      const row = el("li", { class: `${step.away ? "away" : ""} ${step.failed ? "failed" : ""}` }, step.text);
      row.style.setProperty("--depth", step.depth || 0);
      return row;
    }));
    this.say("bot", item.answer, { source: `Recorded ${file.recorded}: ${file.model}, took ${item.seconds} seconds. Not live.`, steps });
    this.list.scrollTop = question.offsetTop - this.list.offsetTop;
  }
}
