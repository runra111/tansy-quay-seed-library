// Everything the page asks the visitor before an agent or a button goes further: contact
// with another site, signing the season book, and the address of a library to call.
import { plainLine } from "../agents/peer-link.js";
import { el, $, listWords } from "./dom.js";

export class Asks {
  constructor(season) { this.season = season; }

  hooks() {
    return {
      consent: (info) => this.consent(info),
      confirm: (items) => this.confirm(items),
      link: () => this.address(),
    };
  }

  /** The approval card. Nothing has been fetched from the other site when it opens. */
  consent(info) {
    const holder = this.season.running ? $("#consent") : $("#chat-consent");
    return new Promise((resolve) => {
      // Each question is a new element, so an answer can never land on the next one.
      const box = el("div", { class: "consent" });
      const answer = (value) => { box.remove(); resolve(value); };
      const heading = el("h3", { tabIndex: -1 }, `Contact ${plainLine(info.peerLabel, 60)}?`);
      box.replaceChildren(
        heading,
        el("p", {}, "Site: ", el("code", {}, plainLine(info.peerOrigin, 200))),
        el("p", {}, this.season.running ? plainLine(info.requestText, 400) : `This is sent to its agents, which run in this browser: “${plainLine(info.requestText, 400)}”`),
        el("div", { class: "row" },
          el("button", { type: "button", class: "primary", onclick: () => answer("allow") }, "Allow once"),
          el("button", { type: "button", onclick: () => answer("always") }, "Allow until I reload"),
          el("button", { type: "button", onclick: () => answer("decline") }, "Do not contact")),
      );
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", heading.textContent);
      holder.append(box);
      box.scrollIntoView({ block: "nearest" });
      heading.focus({ preventScroll: true });
    });
  }

  /** An agent wants to run something that cannot be undone. Only this page's own signing is known. */
  async confirm(items) {
    const own = new URL(document.baseURI).origin;
    if (items.length !== 1 || items[0].action !== "sign_season_plan" || items[0].origin !== own) return false;
    const refusal = this.season.signRefusal(items[0].arguments.expectedVersion);
    if (refusal) throw new Error(refusal);
    return this.confirmSign();
  }

  confirmSign() {
    const { here, elsewhere, season } = this.season.state();
    return this.dialog("Sign the season plan?", [
      el("p", {}, `This writes the plan for ${season} into the season book of ${this.season.library.name}. It is kept in this browser only.`),
      el("ul", {}, here.map((entry) => el("li", {}, `${entry.name} in plot ${entry.plot}`))),
      elsewhere.length ? el("p", {}, `Agreed elsewhere: ${listWords(elsewhere.map((entry) => `${entry.name} at ${entry.library}`))}.`) : "",
    ], "Sign the plan", "Do not sign");
  }

  dialog(title, body, yes, no) {
    return new Promise((resolve) => {
      const heading = el("h2", { tabIndex: -1, id: "ask-title" }, title);
      const node = el("dialog", { "aria-labelledby": "ask-title" }, heading, ...body, el("div", { class: "row" },
        el("button", { type: "button", class: "primary", onclick: () => node.close("yes") }, yes),
        el("button", { type: "button", onclick: () => node.close("no") }, no)));
      node.addEventListener("close", () => { node.remove(); resolve(node.returnValue === "yes"); });
      document.body.append(node);
      node.showModal();
      heading.focus();
    });
  }

  address() {
    return new Promise((resolve) => {
      const input = el("input", { type: "url", id: "ask-url", placeholder: "https://example.org/library/network_name", autocomplete: "off" });
      const node = el("dialog", { "aria-labelledby": "ask-title" },
        el("h2", { tabIndex: -1, id: "ask-title" }, "Which library?"),
        el("p", {}, "The agents want to ask a library this page does not know. Enter its network address, or cancel. Its public agent files are read to check the address, then you are asked before its agents run."),
        el("label", { htmlFor: "ask-url" }, "Address", input),
        el("div", { class: "row" },
          el("button", { type: "button", class: "primary", onclick: () => node.close("yes") }, "Contact this library"),
          el("button", { type: "button", onclick: () => node.close("no") }, "Cancel")));
      node.addEventListener("close", () => { const url = input.value.trim(); node.remove(); resolve(node.returnValue === "yes" && url ? url : null); });
      document.body.append(node);
      node.showModal();
      input.focus();
    });
  }
}
