// "Start a library": a form that builds a complete agentic site for a new seed library,
// and a quick check for any agentic site. Everything happens in this browser.
import { CROPS } from "../core/crops.js";
import { publishedFiles } from "../agents/publish.js";
import { checkManifest, checkNetwork, checkSite } from "../kit/check-site.js";
import { libraryFrom, preview } from "../kit/library-form.js";
import { zip } from "../kit/zip.js";
import { $, el } from "./dom.js";

const PLOT = [["code", "Code", "text"], ["areaM2", "Area, m²", "text"], ["x", "Metres east", "text"], ["y", "Metres north", "text"]];
const LOT = [["name", "Variety", "text"], ["species", "Crop", "species"], ["seeds", "Seeds", "text"], ["initial", "First germination, %", "text"], ["date", "Last test", "date"], ["germination", "Test result, %", "text"], ["moisture", "Moisture, %", "text"], ["celsius", "Storage, °C", "text"]];
const EXAMPLE = {
  name: "Hollin Weir Seed Library", place: "Invented example: a mill room by a weir", season: "2027", eastKm: "-7", northKm: "-8.5", maxGrowOuts: "4", maxGuests: "2",
  plots: [{ code: "H1", areaM2: "40", x: "0", y: "0" }, { code: "H2", areaM2: "26", x: "560", y: "130" }],
  lots: [
    { name: "Weir Keeper onion", species: "Allium cepa", seeds: "420", initial: "92", date: "2024-10-01", germination: "78", moisture: "7.5", celsius: "10" },
    { name: "Millrace bean", species: "Phaseolus vulgaris", seeds: "160", initial: "96", date: "2025-02-01", germination: "88", moisture: "9", celsius: "12" },
  ],
};
let kit = null;

function row(kind, fields, values = {}) {
  const controls = fields.map(([key, label, type]) => {
    const input = type === "species"
      ? el("select", { dataset: { key } }, Object.entries(CROPS).map(([species, crop]) => el("option", { value: species }, crop.name)))
      : el("input", { type: type === "date" ? "date" : "text", dataset: { key }, autocomplete: "off", inputMode: type === "text" && !["name", "code"].includes(key) ? "decimal" : undefined });
    if (values[key] !== undefined) input.value = values[key];
    return el("label", {}, label, input);
  });
  const node = el("div", { class: "line-row", dataset: { kind } }, controls,
    el("button", { type: "button", onclick: () => { const next = $(`#add-${kind}`); node.remove(); next.focus(); } }, "Remove"));
  return node;
}

const rowsOf = (kind) => [...document.querySelectorAll(`[data-kind="${kind}"]`)].map((node) => Object.fromEntries([...node.querySelectorAll("[data-key]")].map((input) => [input.dataset.key, input.value])));

function fill(values) {
  for (const key of ["name", "place", "season", "eastKm", "northKm", "maxGrowOuts", "maxGuests"]) $(`#f-${key}`).value = values[key];
  $("#plots").replaceChildren(...values.plots.map((plot) => row("plot", PLOT, plot)));
  $("#lots").replaceChildren(...values.lots.map((lot) => row("lot", LOT, lot)));
}

function report(box, rows) {
  const names = { pass: "Pass", fail: "Fail", note: "Note" };
  box.append(...rows.map((item) => el("li", {}, el("b", {}, names[item.state]), el("span", {}, item.text))));
}

async function make(event) {
  event.preventDefault();
  const out = $("#make-out");
  const list = $("#make-report");
  list.replaceChildren();
  try {
    const values = Object.fromEntries(["name", "place", "season", "eastKm", "northKm", "maxGrowOuts", "maxGuests"].map((key) => [key, $(`#f-${key}`).value]));
    const library = libraryFrom({ ...values, sharesPlotPositions: $("#f-shares").checked, plots: rowsOf("plot"), lots: rowsOf("lot") });
    const partners = kit.libraries.filter((_, i) => $(`#partner-${i}`).checked);
    const files = publishedFiles(library, partners);
    const manifest = JSON.parse(files["agent-manifest.json"]);
    const rows = [...checkManifest(manifest), ...checkNetwork(manifest.networks[0], files[`${library.network}.network.json`])];
    report(list, rows);
    if (rows.some((item) => item.state === "fail")) throw new Error("The files do not pass the check, so no archive was made.");
    out.textContent = "Collecting the page and the runtime…";
    const archive = new Map(Object.entries(files).map(([name, text]) => [`${library.slug}/${name}`, new TextEncoder().encode(text)]));
    archive.set(`${library.slug}/.nojekyll`, new Uint8Array());
    archive.set(`${library.slug}/recordings.json`, new TextEncoder().encode('{"conversations": []}\n'));
    for (const name of kit.files) {
      const response = await fetch(name);
      if (!response.ok) throw new Error(`${name} could not be read (${response.status}). Reload the page and try again.`);
      archive.set(`${library.slug}/${name}`, new Uint8Array(await response.arrayBuffer()));
    }
    const link = el("a", { href: URL.createObjectURL(new Blob([zip(archive)], { type: "application/zip" })), download: `${library.slug}.zip` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    out.textContent = `Saved ${library.slug}.zip with ${archive.size} files.`;
    $("#next").replaceChildren(
      el("h3", {}, "What to do next"),
      el("ol", { class: "file-list" },
        el("li", {}, "Unpack the archive and put the folder on any static host that allows other sites to read it, such as GitHub Pages."),
        el("li", {}, `Its network address is the folder's address followed by /${library.network}. Give that address to other libraries.`),
        el("li", {}, "They add it under Season plan, Add a library by its address."),
        el("li", {}, "To change the records later, edit library.json.")),
      el("h3", {}, "What its records say"),
      el("ul", { class: "file-list" }, preview(library).map((line) => el("li", {}, line))));
  } catch (error) { out.textContent = error.message; }
}

async function check(event) {
  event.preventDefault();
  const out = $("#check-out");
  const list = $("#check-report");
  list.replaceChildren();
  try {
    out.textContent = "Reading its public files…";
    const rows = await checkSite($("#check-url").value, { onRow: (item) => report(list, [item]) });
    const failed = rows.filter((item) => item.state === "fail").length;
    out.textContent = failed ? `${failed} ${failed === 1 ? "point" : "points"} to fix.` : "The public files hold together.";
  } catch (error) { out.textContent = error instanceof TypeError ? "Enter the full address of the site, starting with https." : error.message; }
}

async function start() {
  $("#add-plot").addEventListener("click", () => { const node = row("plot", PLOT); $("#plots").append(node); node.querySelector("input").focus(); });
  $("#add-lot").addEventListener("click", () => { const node = row("lot", LOT); $("#lots").append(node); node.querySelector("input").focus(); });
  $("#example").addEventListener("click", () => { fill(EXAMPLE); $("#make-out").textContent = "Filled with an invented example."; });
  $("#kit").addEventListener("submit", make);
  $("#check").addEventListener("submit", check);
  $("#plots").append(row("plot", PLOT, { code: "A1", x: "0", y: "0" }));
  $("#lots").append(row("lot", LOT));
  $("#check-url").value = new URL("./", location.href).href;
  try {
    const response = await fetch("kit.json");
    if (!response.ok) throw new Error(String(response.status));
    kit = await response.json();
    $("#partners").replaceChildren(...kit.libraries.map((library, i) => el("label", { class: "tick" }, el("input", { type: "checkbox", id: `partner-${i}`, checked: true }), ` ${library.name} (invented demo)`)));
  } catch (error) {
    $("#make-out").textContent = `The list of kit files could not be read (${error.message}). Reload the page to try again.`;
    $("#make").disabled = true;
  }
  document.documentElement.dataset.ready = "yes";
}

start();
