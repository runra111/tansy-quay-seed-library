// What answers when the visitor has given no model: a fixed script, not a language model.
//
// The runtime calls it exactly where it would call a model, for this library's agents and
// for a partner's agents that run in this browser. It looks for a few words, picks a tool,
// and writes its sentence from the tool's result. The tool calls, the approval cards, the
// other sites and the numbers are all real; only the choice of words is fixed.

import { CROPS } from "../core/crops.js";

let sequence = 0;
const percent = (value) => `${Math.round(value * 100)}%`;
const list = (parts) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

function call(name, args = {}) {
  sequence += 1;
  return { content: "", toolCalls: [{ id: `rule_${sequence}`, type: "function", function: { name, arguments: JSON.stringify(args) } }], finishReason: "tool_calls", usage: null, model: "rule-script" };
}

function say(content) {
  return { content, toolCalls: [], finishReason: "stop", usage: null, model: "rule-script" };
}

/** A tool result as { ok, value, text }. */
export function readResult(content) {
  try {
    const parsed = JSON.parse(content);
    if (parsed?.status === "succeeded") return { ok: parsed.result?.ok !== false, value: parsed.result, text: parsed.result?.reason || "" };
    if (parsed?.status) return { ok: false, value: null, text: parsed.status === "cancelled" ? "You said no, so nothing was changed." : `It did not finish: ${parsed.error || parsed.status}.` };
    if (typeof parsed?.text === "string") return { ok: true, value: null, text: parsed.text };
    return { ok: true, value: parsed, text: "" };
  } catch {
    return { ok: !/^(Error|Skipped|The user declined)/.test(content), value: null, text: content };
  }
}

export function dueText(value) {
  const last = value.varieties.filter((row) => row.status === "last-chance");
  const due = value.varieties.filter((row) => row.status === "due");
  const line = (row) => `${row.name} (${percent(row.germination)} alive, ${row.living} living seeds, ${row.needed} needed${row.status === "due" ? `, can be regrown until ${row.canBeRegrownUntil}` : ""})`;
  const parts = [];
  if (last.length) parts.push(`Last chance this season at ${value.library}: ${list(last.map(line))}.`);
  if (due.length) parts.push(`Due, but can still wait a year: ${list(due.map(line))}.`);
  return parts.join(" ") || `Nothing must be regrown at ${value.library} this season.`;
}

export function offerText(value, asked) {
  const taken = value.entries.filter((entry) => !asked.length || asked.includes(entry.id));
  const refused = value.declined.filter((row) => !asked.length || asked.includes(row.id));
  const parts = [];
  if (taken.length) parts.push(`We could grow ${list(taken.map((entry) => `${entry.id} in plot ${entry.plot}`))}.`);
  if (refused.length) parts.push(`We cannot take ${list(refused.map((row) => `${row.id} (${row.reason})`))}.`);
  return parts.join(" ") || "There is nothing in the request we can plan for.";
}

function roundText(value) {
  const parts = [];
  const sent = value.elsewhere.filter((entry) => entry.guest);
  parts.push(value.agreed_with.length ? `Plan agreed with ${list(value.agreed_with)}.` : "No other library took part, so this is our plan alone.");
  parts.push(`Here: ${list(value.here.map((entry) => `${entry.name} in ${entry.plot}`)) || "nothing"}.`);
  if (sent.length) parts.push(`Guests at other libraries: ${list(sent.map((entry) => `${entry.name} at ${entry.library}`))}.`);
  if (value.without_a_place.length) parts.push(`Without a place: ${list(value.without_a_place.map((row) => row.name))}.`);
  if (value.not_reached?.length) parts.push(`Not reached: ${list(value.not_reached.map((row) => `${row.library} (${row.reason})`))}.`);
  return parts.join(" ");
}

function foundText({ value, text }) {
  if (!value) return text;
  const parts = [value.we_could_grow ? `We could grow ${value.we_could_grow.name} for ${value.we_could_grow.library} in plot ${value.we_could_grow.plot}.` : "Our plot fits none of the varieties that need a place."];
  if (value.waiting.length) parts.push(`Without a place at their own library: ${list(value.waiting.map((row) => `${row.name} (${row.library})`))}.`);
  if (value.not_reached.length) parts.push(`Not reached: ${list(value.not_reached.map((row) => `${row.library} (${row.reason})`))}.`);
  return parts.join(" ");
}

function speciesIn(words) {
  return Object.entries(CROPS).find(([, crop]) => words.includes(crop.name.toLowerCase()) || words.includes(crop.name.toLowerCase().split(" ").pop()))?.[0] || "";
}

/** Ids, species and status written as "id (Species name, status)" in a request. */
export function requestsIn(text) {
  const found = [];
  for (const match of text.matchAll(/([a-z0-9][a-z0-9-]{2,59}) \(([A-Z][a-z]+ [a-z]+), (last-chance|due)\)/g)) {
    found.push({ id: match[1], species: match[2], status: match[3] });
  }
  return found.slice(0, 20);
}

export function ruleScript(messages, tools = []) {
  const names = new Set((tools || []).map((tool) => tool.function.name));
  let start = messages.length - 1;
  while (start > 0 && messages[start].role !== "user") start -= 1;
  const asked = String(messages[start]?.content || "");
  const words = asked.toLowerCase();
  const results = messages.slice(start + 1).filter((message) => message.role === "tool");
  const done = (name) => results.find((message) => message.name === name);
  const requests = requestsIn(asked);

  if (names.has("collection_keeper")) {
    const partners = [...names].filter((name) => !name.startsWith("website_") && !["collection_keeper", "plot_planner", "guest_library", "render_cruse"].includes(name));
    // Another site's agent asks what we could grow.
    if (requests.length) {
      const offer = done("website_offer_grow_outs");
      if (!offer) return names.has("website_offer_grow_outs") ? call("website_offer_grow_outs", { requests }) : say("This library shares no offers with this page.");
      const read = readResult(offer.content);
      return say(read.value ? offerText(read.value, requests.map((row) => row.id)) : read.text);
    }
    for (const helper of ["plot_planner", "collection_keeper"]) {
      const reply = done(helper);
      if (reply) return say(readResult(reply.content).text);
    }
    const named = partners.filter((name) => words.includes(labelFor(name, tools).toLowerCase().replace(/ seed library$/, "")));
    const wantsGuest = /another library|new library|by address|guest library/.test(words);
    if (/\bask\b|\bother (librar|site)|\bneighbou?r/.test(words) && !/\bplan\b|\bagree\b|\bround\b/.test(words)) {
      const own = done("website_offer_grow_outs");
      if (!own) return call("website_offer_grow_outs", { requests: [] });
      const due = done("website_get_due_list");
      if (!due) return call("website_get_due_list");
      const homeless = readResult(own.content).value?.declined || [];
      const rows = (readResult(due.content).value?.varieties || []).filter((row) => homeless.some((item) => item.id === row.id)).slice(0, 2);
      if (!rows.length) return say("Every variety that must be regrown has a plot here, so there is nothing to ask for.");
      const request = `Could you grow ${rows.map((row) => `${row.id} (${row.species}, ${row.status})`).join(" and ")}?`;
      const targets = wantsGuest ? ["guest_library"] : (named.length ? named : partners);
      for (const target of targets) if (!done(target)) return call(target, { request });
      return say(targets.map((target) => `${target === "guest_library" ? "The library you gave" : labelFor(target, tools)} answered: ${readResult(done(target).content).text}`).join(" "));
    }
    if (/\bplan\b|\bagree|\bround\b|\bsign\b|\bplot\b|\bplots\b/.test(words)) return call("plot_planner", { request: asked });
    if (/regrow|\bdue\b|must|lost|last|germinat|\bold\b|alive|which|what|why|when|variet|seed/.test(words)) return call("collection_keeper", { request: asked });
    return say("This is a fixed script, not a language model. It can answer: which varieties must be regrown, what the other libraries could grow for us, and it can run the season round. For open questions, add your own model in the settings.");
  }

  if (names.has("website_run_season_round")) {
    const signed = done("website_sign_season_plan");
    if (signed) {
      const read = readResult(signed.content);
      return say(read.ok && read.value ? `The season book for ${read.value.season} is signed, with ${read.value.varieties} varieties here.` : read.text);
    }
    if (/\bsign\b/.test(words)) {
      const plan = done("website_get_season_plan");
      if (!plan) return call("website_get_season_plan");
      return call("website_sign_season_plan", { expectedVersion: readResult(plan.content).value?.version || 1 });
    }
    if (/agree|round|others|other librar|together|with/.test(words)) {
      const round = done("website_run_season_round");
      if (!round) return call("website_run_season_round");
      const read = readResult(round.content);
      return say(read.value ? roundText(read.value) : read.text);
    }
    const plan = done("website_get_season_plan");
    if (!plan) return call("website_get_season_plan");
    const read = readResult(plan.content);
    return say(read.value ? roundText(read.value) : read.text);
  }

  if (names.has("website_find_seed_to_grow")) {
    const checked = done("plot_checker");
    if (checked) return say(readResult(checked.content).text);
    const search = done("website_find_seed_to_grow");
    if (search) return say(foundText(readResult(search.content)));
    return call(...(speciesIn(words) ? ["plot_checker", { request: asked }] : ["website_find_seed_to_grow"]));
  }
  if (names.has("website_check_our_plot")) {
    const checked = done("website_check_our_plot");
    if (!checked) return speciesIn(words) ? call("website_check_our_plot", { species: speciesIn(words) }) : say("Name a crop, such as squash or lettuce.");
    const read = readResult(checked.content);
    return say(read.value ? `${read.value.ok ? "Yes" : "No"}: ${read.value.reason}.` : read.text);
  }

  if (names.has("website_get_due_list")) {
    const due = done("website_get_due_list");
    if (!due) return call("website_get_due_list");
    const read = readResult(due.content);
    return say(read.value ? dueText(read.value) : read.text);
  }
  return say("This agent offers this page no tools, so the fixed script has nothing to answer from.");
}

function labelFor(name, tools) {
  const described = tools.find((tool) => tool.function.name === name)?.function.description || "";
  return /^Hand off to the (.{1,60}) network\./.exec(described)?.[1] || name;
}
