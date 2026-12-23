// Talks to one other library, by the same steps the runtime uses for a partner network:
// approval, agent-manifest.json, the exact network, validation, then its action bridge.
// Everything that comes back is untrusted: it is size-limited, checked against a strict
// schema, and only ever shown as text.
import { ActionBridgeClient, sameOriginAsset } from "../../runtime/action-transport.js";
import { cloneData, validateData } from "../../runtime/actions.js";
import { fetchManifest, RemoteRegistry } from "../../runtime/remote.js";
import { randomUuid } from "../../runtime/web-crypto.js";
import { SCHEMAS } from "../core/desk.js";

export const REPLY_TIMEOUT_MS = 8000;

function within(promise, ms, what) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms / 1000} seconds`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** One line of plain text: no control characters, no direction marks, no line breaks. */
export function plainLine(text, limit = 200) {
  return String(text ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}

/** Check a reply against its published shape, and make every string one plain line. */
export function cleanReply(question, value) {
  const copy = cloneData(value);
  validateData(SCHEMAS[question].output, copy, "reply");
  const walk = (node) => {
    if (typeof node === "string") return plainLine(node, 300);
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([key, item]) => [key, walk(item)]));
    return node;
  };
  return walk(copy);
}

export class PeerLink {
  /**
   * :param engine: The runtime engine of this page, for its consent and policy checks.
   * :param url: The partner's network URL.
   * :param label: The name to show for it.
   * :param onCall: Told about every question: { url, question, args, reply, error, ms }.
   */
  constructor({ engine, url, label, onCall = () => {}, timeoutMs = REPLY_TIMEOUT_MS }) {
    this.engine = engine;
    this.url = url;
    this.label = plainLine(label, 60);
    this.onCall = onCall;
    this.timeoutMs = timeoutMs;
    const peer = RemoteRegistry.peerOf(url, engine.top.base);
    this.folder = peer.folder;
    this.network = peer.name;
    this.key = `${peer.folder}/${peer.name}`;
    this.client = null;
  }

  /** Ask the visitor, then load the partner's public files. Nothing is fetched before a yes. */
  async open(purpose) {
    this.engine._assertAllowedPeer(this.folder, this.engine.top.manifest);
    const decision = await this.engine.requestConsent({
      kind: "network", peerLabel: this.label, peerOrigin: this.folder, requestText: purpose, est: { totalTokens: 0, costText: "no model used" },
    });
    if (decision !== "allow") throw new DeclinedError(this.label);
    const started = performance.now();
    try {
      const { manifest, base } = await within(fetchManifest(this.folder), this.timeoutMs, "reading agent-manifest.json");
      const entry = manifest.networks.find((network) => network?.name === this.network);
      if (!entry) throw new Error(`the site publishes no network named ${this.network}`);
      // Compiles and validates the partner's network, as the runtime does before running it.
      await within(this.engine._compile(base, manifest, entry), this.timeoutMs, "reading the agent network");
      if (!manifest.actions?.bridge) throw new Error("the site shares no actions");
      this.client = new ActionBridgeClient(sameOriginAsset(base, manifest.actions.bridge), this.label);
      await within(this.client.connect(), this.timeoutMs, "connecting to the action bridge");
      const catalog = await within(this.client.request("catalog"), this.timeoutMs, "reading the shared actions");
      for (const name of Object.keys(SCHEMAS)) {
        const shared = Array.isArray(catalog) && catalog.find((action) => action?.name === name);
        if (!shared || shared.effect !== "read") throw new Error(`the site does not share ${name}`);
      }
      this.onCall({ url: this.key, question: "open", args: { files: [`${base}/agent-manifest.json`, entry.hocon, manifest.actions.bridge] }, reply: { network: this.network }, ms: performance.now() - started });
    } catch (error) {
      this.close();
      this.onCall({ url: this.key, question: "open", args: { url: this.url }, error: plainLine(error.message), ms: performance.now() - started });
      throw error;
    }
    return this;
  }

  async ask(question, args = {}) {
    if (!this.client) throw new Error(`${this.label} is not connected`);
    const started = performance.now();
    try {
      validateData(SCHEMAS[question].input, args);
      const value = await within(this.client.request("execute", { name: question, args, requestId: randomUuid(), slyData: {} }), this.timeoutMs, "the answer");
      const reply = cleanReply(question, value);
      this.onCall({ url: this.key, question, args, reply, ms: performance.now() - started });
      return reply;
    } catch (error) {
      this.onCall({ url: this.key, question, args, error: plainLine(error.message), ms: performance.now() - started });
      throw error;
    }
  }

  due_list() { return this.ask("get_due_list"); }
  offer(args) { return this.ask("offer_grow_outs", args); }
  check(args) { return this.ask("check_plan", args); }

  close() {
    this.client?.dispose();
    this.client = null;
  }
}

export class DeclinedError extends Error {
  constructor(label) { super(`you chose not to contact ${label}`); this.declined = true; }
}
