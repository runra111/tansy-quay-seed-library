// A quick check of any agentic website, run in this browser: can another site read it, and
// does its agent network hold together? It covers the public files only. The full check,
// with a browser that uses the page, is the conformance tool of the spec's repository.
import { AgentNetwork, validateNetwork } from "../../runtime/kernel.js";
import { parseHocon } from "../../runtime/hocon.js";

const TIMEOUT_MS = 8000;
const MAX_BYTES = 2_000_000;
const SECRET = /\b(sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})/;

async function readText(url, fetcher) {
  let response;
  try {
    response = await fetcher(url, { credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new Error(error?.name === "TimeoutError" ? "no answer within 8 seconds" : "another site cannot read it: it is missing, or its CORS header does not allow it");
  }
  if (!response.ok) throw new Error(`the server answered ${response.status}`);
  const text = await response.text();
  if (text.length > MAX_BYTES) throw new Error("the file is larger than 2 MB");
  return text;
}

export function siteFolder(address) {
  const url = new URL(String(address).trim());
  if (!/^https?:$/.test(url.protocol)) throw new Error("The address must start with https.");
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/[^/]*\.(html?|json)$/, "").replace(/\/*$/, "/");
  return url.href;
}

/** Checks a manifest object. Returns rows { state: "pass" | "fail" | "note", text }. */
export function checkManifest(manifest) {
  const rows = [];
  const add = (ok, good, bad) => rows.push({ state: ok ? "pass" : "fail", text: ok ? good : bad });
  const networks = Array.isArray(manifest?.networks) ? manifest.networks : [];
  add(networks.length > 0 && networks.every((entry) => ["name", "front_man", "hocon"].every((key) => typeof entry?.[key] === "string" && entry[key])),
    `networks lists ${networks.length}, each with name, front_man and hocon`, "networks must list at least one network with name, front_man and hocon");
  const router = manifest?.llm_router || {};
  const real = [router.byok_router, router.mock ? "" : router.base_url].filter((value) => typeof value === "string" && /^https:\/\//.test(value));
  add(real.length > 0, `a model router is named: ${real[0] || ""}`, "llm_router must name an https router for the visitor's own key, or a default one");
  rows.push(manifest?.peer_policy || manifest?.allowed_peers
    ? { state: "pass", text: `a partner policy is published: ${String(manifest.peer_policy?.mode || "allowed_peers").slice(0, 40)}` }
    : { state: "note", text: "no peer_policy: say which other sites may be contacted" });
  add(!SECRET.test(JSON.stringify(manifest)), "no key or token found in the manifest", "the manifest seems to hold a key or token: remove it and revoke it");
  return rows;
}

/** Checks one network's text against its manifest entry. */
export function checkNetwork(entry, text) {
  const rows = [];
  const add = (ok, good, bad) => rows.push({ state: ok ? "pass" : "fail", text: ok ? good : bad });
  const title = String(entry.name).slice(0, 80);
  let config;
  try { config = parseHocon(text); } catch (error) { return [{ state: "fail", text: `${title}: the file cannot be read: ${String(error.message).slice(0, 200)}` }]; }
  let network;
  let result;
  try { network = new AgentNetwork(config, entry.name); result = validateNetwork(network); } catch (error) { return [{ state: "fail", text: `${title}: ${String(error.message).slice(0, 200)}` }]; }
  add(!result.errors?.length, `${title}: the network passes the runtime's validation`, `${title}: ${(result.errors || []).join("; ").slice(0, 400)}`);
  const agents = (config.tools || []).filter((tool) => tool?.instructions);
  add(agents.length >= 2, `${title}: ${agents.length} agents with instructions`, `${title}: a network needs at least two agents with instructions, this has ${agents.length}`);
  add(network.findFrontMan() === entry.front_man, `${title}: the front man is ${entry.front_man}`, `${title}: the manifest names ${String(entry.front_man).slice(0, 60)}, the network starts with ${network.findFrontMan()}`);
  const silent = agents.filter((agent) => !agent.function?.description).map((agent) => agent.name);
  add(!silent.length, `${title}: every agent describes itself`, `${title}: no function description: ${silent.join(", ").slice(0, 200)}`);
  add(!SECRET.test(text), `${title}: no key or token found`, `${title}: the file seems to hold a key or token: remove it and revoke it`);
  const partners = new Set((config.tools || []).flatMap((tool) => (Array.isArray(tool?.tools) ? tool.tools : [])).filter((ref) => typeof ref === "string" && /^https?:\/\//.test(ref)));
  rows.push({ state: "note", text: partners.size ? `${title}: can call ${partners.size} other ${partners.size === 1 ? "site" : "sites"}` : `${title}: calls no other site` });
  return rows;
}

export async function checkSite(address, { fetcher = (...args) => fetch(...args), onRow = () => {} } = {}) {
  const rows = [];
  const push = (...list) => { for (const row of list) { rows.push(row); onRow(row); } };
  const folder = siteFolder(address);
  let manifest;
  try {
    manifest = JSON.parse(await readText(`${folder}agent-manifest.json`, fetcher));
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("it is not a JSON object");
    push({ state: "pass", text: "agent-manifest.json can be read by other sites" });
  } catch (error) {
    push({ state: "fail", text: `agent-manifest.json: ${String(error.message).slice(0, 200)}` });
    return rows;
  }
  push(...checkManifest(manifest));
  for (const entry of (Array.isArray(manifest.networks) ? manifest.networks : []).slice(0, 12)) {
    if (typeof entry?.hocon !== "string" || typeof entry?.name !== "string") continue;
    try {
      const file = new URL(entry.hocon.replace(/^\/(?!\/)/, ""), folder);
      if (!/^https?:$/.test(file.protocol)) throw new Error("its address is not a web address");
      push(...checkNetwork(entry, await readText(file.href, fetcher)));
    } catch (error) { push({ state: "fail", text: `${entry.name.slice(0, 80)}: ${String(error.message).slice(0, 200)}` }); }
  }
  const bridge = manifest.actions?.bridge;
  if (typeof bridge === "string") {
    try { await readText(new URL(bridge.replace(/^\/(?!\/)/, ""), folder).href, fetcher); push({ state: "pass", text: "an action bridge is published, so other sites can use its shared actions" }); } catch (error) { push({ state: "fail", text: `the action bridge: ${error.message}` }); }
  } else push({ state: "note", text: "no action bridge: other sites can run its agents but not its page's actions" });
  return rows;
}
