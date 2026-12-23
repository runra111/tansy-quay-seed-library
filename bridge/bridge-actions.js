// What this library answers to other agentic sites, whoever they are. Three reads, run
// here on the library's own origin and on its own rules. Nothing can be written.
import { DESCRIPTIONS, SCHEMAS, SeedDesk } from "../js/core/desk.js";
import { SHARED_ACTIONS } from "../js/agents/publish.js";

export async function registerActions(actions) {
  const response = await fetch(new URL("../library.json", import.meta.url));
  if (!response.ok) throw new Error("This library's records could not be read.");
  const desk = new SeedDesk(await response.json());
  for (const name of SHARED_ACTIONS) {
    actions.register({
      name,
      description: DESCRIPTIONS[name],
      inputSchema: SCHEMAS[name].input,
      outputSchema: SCHEMAS[name].output,
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      timeoutMs: 20000,
      execute: (args) => desk[name](args),
    });
  }
}
