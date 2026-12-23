// The one Season object of this page, shared by the page's own code and the agents' actions.
import { Season } from "./season.js";

let loading = null;

export function siteBase() {
  return new URL("../../", import.meta.url).href.replace(/\/$/, "");
}

async function readJson(name) {
  const response = await fetch(`${siteBase()}/${name}`);
  if (!response.ok) throw new Error(`${name} could not be read (${response.status}).`);
  return response.json();
}

export function page() {
  loading ||= (async () => {
    const [library, partners] = await Promise.all([readJson("library.json"), readJson("partners.json")]);
    let storage = null;
    try { storage = window.localStorage; } catch { /* private mode: the book lasts one visit */ }
    return new Season(library, partners, storage);
  })();
  return loading;
}
