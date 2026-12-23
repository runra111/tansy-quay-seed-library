/** Build an element. Children that are strings become text, so nothing from another site is ever markup. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key in node && key !== "list") node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

export const $ = (selector) => document.querySelector(selector);
export const percent = (value) => `${Math.round(value * 100)}%`;
export function listWords(parts) {
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
export const NUMBERS = ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** Bold and italic marks of a model's answer as elements. Everything else stays plain text. */
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map((part) => {
    if (part.startsWith("**") && part.length > 4) return el("strong", {}, part.slice(2, -2));
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return el("em", {}, part.slice(1, -1));
    return part;
  });
}

/** An answer as paragraphs and lists. No HTML and no links are ever made from it. */
export function answerNodes(text) {
  const nodes = [];
  let list = null;
  for (const line of String(text).split(/\r?\n/)) {
    const item = /^\s*(?:[-*•]|\d{1,2}[.)])\s+(.*)$/.exec(line);
    if (item) {
      if (!list) { list = el("ul"); nodes.push(list); }
      list.append(el("li", {}, inline(item[1])));
    } else {
      if (line.trim()) { list = null; nodes.push(el("p", {}, inline(line.replace(/^#+\s*/, "").trim()))); }
    }
  }
  return nodes.length ? nodes : [el("p", {}, "")];
}
