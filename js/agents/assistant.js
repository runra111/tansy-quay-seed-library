// Starts the browser runtime for this library and connects it to the page: which model
// answers, the approval card, the confirmation dialog, and the address prompt.
import { Engine } from "../../runtime/engine.js";
import { setLocalScript } from "../../runtime/llm.js";
import { setActionWindowPrompt } from "../../runtime/action-transport.js";
import { TraceBus } from "../../runtime/trace.js";
import { siteBase } from "./page-season.js";
import { ruleScript } from "./rule-script.js";

setLocalScript(ruleScript);
// Libraries share reads only. A partner that wants to open its own window is refused.
setActionWindowPrompt(async () => { throw new Error("The other site did not open its action bridge, so none of its tools can be used."); });

/** Load this site's published network. Settings stay in this object: never in storage or a URL. */
export async function startEngine({ settings = null, asks, consent = new Map() }) {
  const engine = new Engine({
    originUrl: siteBase(),
    trace: new TraceBus(),
    byokKey: settings?.key || "",
    routerOverride: settings?.router || "",
    modelOverride: settings?.model || "",
  });
  engine.consent = consent;
  // The runtime would keep the address of a library the visitor typed in localStorage.
  // Here it lasts as long as the page, so that storage holds nothing but the season book.
  const links = new Map();
  engine._storedLink = (...key) => links.get(key.join(" ")) || "";
  engine._forgetLink = (...key) => { links.delete(key.join(" ")); };
  engine._persistLink = async (base, network, reference, target) => { links.set([base, network, reference].join(" "), target); };
  await engine.loadTop();
  engine.onConsent = asks.consent;
  engine.onActionConfirm = asks.confirm;
  engine.onLinkRequired = asks.link;
  return engine;
}

/** "http://localhost:11434/v1/" and similar to a usable base address, or an error to show. */
export function readSettings({ router, model, key }) {
  let url;
  try { url = new URL(String(router || "").trim()); } catch { throw new Error("Enter the full address of the model service, such as https://example.org/v1."); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("Use an https address, or http for a model on this computer.");
  if (url.username || url.password || url.search) throw new Error("Put the key in the key field, not in the address.");
  if (!String(model || "").trim()) throw new Error("Enter the name of a model that service offers.");
  const secret = String(key || "").trim();
  if (!secret && !local) throw new Error("Enter your key for that service.");
  return { router: url.href.replace(/\/$/, ""), model: String(model).trim(), key: secret || "local" };
}
