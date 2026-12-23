// The season round: libraries agree who regrows what. Rule-based, no model.
//
// The caller ("convener") never sees another library's plots or rules. It only asks each
// one the three questions in desk.js and builds a plan from the answers:
//   1. every library plans its own varieties;
//   2. what is left over is offered to each library in turn, until nobody can take more.
//      A library may drop a guest to take a more urgent one; the total never falls;
//   3. for each variety still without a place, a swap is tried: one library makes room,
//      and another takes what it dropped. The swap is kept only if the total rises;
//   4. every library checks its final part, and the convener checks distances between
//      libraries and that nothing is planned twice.
import { cropOf } from "./crops.js";
import { valueOf } from "./planner.js";

export const MAX_QUESTIONS = 80;

/**
 * libraries: [{ key, due_list(), offer(args), check(args) }], async, the convener first.
 * A library that fails is left out from then on, and the round goes on without it.
 */
export async function seasonRound(libraries, { onStep = () => {}, swaps = true } = {}) {
  let questions = 0;
  const failed = [];
  const alive = new Map(libraries.map((library) => [library.key, library]));
  const ask = async (library, question, args) => {
    if (questions >= MAX_QUESTIONS) throw new BudgetError();
    questions += 1;
    return library[question](args);
  };
  const lose = (library, error) => {
    if (error instanceof BudgetError) throw error;
    alive.delete(library.key);
    failed.push({ key: library.key, reason: String(error?.message || error).slice(0, 200) });
    onStep({ type: "lost", key: library.key, reason: failed[failed.length - 1].reason });
  };

  // What must be regrown.
  const items = new Map();
  const cards = new Map();
  for (const library of libraries) {
    try {
      const card = await ask(library, "due_list");
      const mine = [];
      for (const row of card.varieties) {
        if (items.has(row.id)) throw new Error(`variety id ${row.id} is already used by another library`);
        mine.push({ ...row, owner: library.key });
      }
      for (const row of mine) items.set(row.id, row);
      cards.set(library.key, card);
      onStep({ type: "due", key: library.key, count: mine.length });
    } catch (error) {
      lose(library, error);
    }
  }

  const plan = new Map([...alive.keys()].map((key) => [key, []]));
  const holder = () => {
    const map = new Map();
    for (const [key, entries] of plan) for (const entry of entries) map.set(entry.id, key);
    return map;
  };
  const value = () => {
    let total = 0;
    for (const [key, entries] of plan) for (const entry of entries) total += worth(entry.id, key);
    return total;
  };
  const worth = (id, key) => valueOf({ status: items.get(id).status, guest: items.get(id).owner !== key });
  const unplaced = () => {
    const placed = holder();
    return [...items.values()].filter((item) => !placed.has(item.id) && (alive.has(item.owner) || cards.has(item.owner)))
      .sort((a, b) => valueOf(b) - valueOf(a) || (a.id < b.id ? -1 : 1));
  };
  const elsewhere = (key) => [...holder()].filter(([id, at]) => items.get(id).owner === key && at !== key).map(([id]) => id);
  const wanted = (key, extra) => {
    const list = [];
    for (const entry of plan.get(key)) if (items.get(entry.id).owner !== key) list.push(items.get(entry.id));
    for (const item of extra) if (item.owner !== key && !list.includes(item)) list.push(item);
    return list.map(({ id, species, status }) => ({ id, species, status }));
  };
  const offer = async (library, extra, must = [], away = elsewhere(library.key)) => {
    const requests = wanted(library.key, extra);
    const reply = await ask(library, "offer", { requests, placedElsewhere: away, ...(must.length ? { must } : {}) });
    if (!reply.possible) return null;
    const allowed = new Set(requests.map((request) => request.id));
    for (const row of items.values()) if (row.owner === library.key && !away.includes(row.id)) allowed.add(row.id);
    const seen = new Set();
    for (const entry of reply.entries) {
      // A site may only answer about varieties it was asked about, under their real species.
      if (!allowed.has(entry.id) || seen.has(entry.id) || items.get(entry.id).species !== entry.species) throw new Error("the offer does not match the question");
      seen.add(entry.id);
    }
    return reply;
  };
  const settle = (key, entries) => plan.set(key, entries.map((entry) => ({ ...entry, guest: items.get(entry.id).owner !== key })));

  let stopped = "";
  let aloneIds = [];
  const reasons = new Map();
  try {
    for (const library of libraries) {
      if (!alive.has(library.key)) continue;
      try {
        const reply = await offer(library, []);
        settle(library.key, reply ? reply.entries : []);
        onStep({ type: "alone", key: library.key, entries: plan.get(library.key) });
      } catch (error) { lose(library, error); plan.delete(library.key); }
    }
    aloneIds = [...holder().keys()];
    onStep({ type: "alone-total", value: value(), left: unplaced().map((item) => item.id) });

    for (let pass = 0; pass < 5; pass += 1) {
      let moved = false;
      for (const library of libraries) {
        const left = unplaced();
        if (!alive.has(library.key) || !left.length) continue;
        try {
          const before = plan.get(library.key).reduce((sum, entry) => sum + worth(entry.id, library.key), 0);
          const reply = await offer(library, left);
          for (const row of reply?.declined || []) reasons.set(`${row.id}@${library.key}`, row.reason);
          const after = (reply?.entries || []).reduce((sum, entry) => sum + worth(entry.id, library.key), 0);
          if (reply && after > before) {
            const had = new Set(plan.get(library.key).map((entry) => entry.id));
            settle(library.key, reply.entries);
            moved = true;
            onStep({ type: "took", key: library.key, ids: reply.entries.filter((entry) => !had.has(entry.id)).map((entry) => entry.id), entries: plan.get(library.key) });
          } else onStep({ type: "passed", key: library.key, ids: left.map((item) => item.id) });
        } catch (error) { lose(library, error); plan.delete(library.key); moved = true; }
      }
      if (!moved) break;
    }

    if (swaps) {
      let improved = true;
      while (improved) {
        improved = false;
        for (const item of unplaced()) {
          for (const first of libraries) {
            if (!alive.has(first.key) || improved) continue;
            const gain = await trySwap(item, first);
            if (gain) improved = true;
          }
          if (improved) break;
        }
      }
    }
  } catch (error) {
    if (!(error instanceof BudgetError)) throw error;
    stopped = `The round stopped after ${MAX_QUESTIONS} questions.`;
  }

  async function trySwap(item, first) {
    const saved = new Map([...plan].map(([key, entries]) => [key, entries.slice()]));
    const before = value();
    let current = first;
    try {
      const made = await offer(first, [item], [item.id]);
      if (!made) return false;
      settle(first.key, made.entries);
      const had = new Set(saved.get(first.key).map((entry) => entry.id));
      const kept = new Set(made.entries.map((entry) => entry.id));
      const dropped = [...had].filter((id) => !kept.has(id)).map((id) => items.get(id));
      if (dropped.length && dropped.length <= 3) {
        for (const second of libraries) {
          if (second === first || !alive.has(second.key)) continue;
          const open = dropped.filter((row) => !holder().has(row.id));
          if (!open.length) break;
          current = second;
          const reply = await offer(second, open);
          const was = plan.get(second.key).reduce((sum, entry) => sum + worth(entry.id, second.key), 0);
          const now = (reply?.entries || []).reduce((sum, entry) => sum + worth(entry.id, second.key), 0);
          if (reply && now > was) settle(second.key, reply.entries);
        }
      }
      if (value() > before) {
        onStep({ type: "swapped", id: item.id, key: first.key, moved: dropped.map((row) => row.id), plan: snapshot() });
        return true;
      }
    } catch (error) {
      for (const [key, entries] of saved) plan.set(key, entries);
      if (error instanceof BudgetError) throw error;
      lose(current, error);
      plan.delete(current.key);
      return false;
    }
    for (const [key, entries] of saved) plan.set(key, entries);
    return false;
  }

  function snapshot() {
    return Object.fromEntries([...plan].map(([key, entries]) => [key, entries.map((entry) => ({ ...entry }))]));
  }

  // Nothing counts until each library has checked its own part.
  const checks = {};
  for (const library of libraries) {
    if (!alive.has(library.key) || !plan.has(library.key)) continue;
    const entries = plan.get(library.key).map(({ id, species, plot }) => ({ id, species, plot }));
    try {
      const check = await library.check({ entries });
      questions += 1;
      checks[library.key] = check;
      onStep({ type: "checked", key: library.key, ok: check.ok, problems: check.problems });
      if (!check.ok) plan.set(library.key, []);
    } catch (error) { lose(library, error); plan.delete(library.key); }
  }
  const between = checkBetween(plan, cards);
  for (const problem of between.problems) {
    const entries = plan.get(problem.key);
    plan.set(problem.key, entries.filter((entry) => entry.id !== problem.id));
  }

  const placed = holder();
  return {
    plan: snapshot(),
    items: [...items.values()],
    left: unplaced().map((item) => ({ id: item.id, reasons: [...reasons].filter(([key]) => key.startsWith(`${item.id}@`)).map(([key, reason]) => ({ key: key.slice(item.id.length + 1), reason })) })),
    placed: [...placed].map(([id, key]) => ({ id, key })),
    value: value(),
    aloneIds,
    checks,
    between,
    cards: Object.fromEntries(cards),
    failed,
    questions,
    stopped,
  };
}

/** Distances between libraries, from the positions they publish. */
export function checkBetween(plan, cards) {
  const problems = [];
  const keys = [...plan.keys()].filter((key) => cards.has(key));
  let nearestM = Infinity;
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      const a = cards.get(keys[i]).position;
      const b = cards.get(keys[j]).position;
      const gap = Math.max(0, Math.hypot(a.eastKm - b.eastKm, a.northKm - b.northKm) * 1000 - a.reachM - b.reachM);
      nearestM = Math.min(nearestM, gap);
      for (const mine of plan.get(keys[i])) {
        for (const other of plan.get(keys[j])) {
          if (mine.species === other.species && gap < cropOf(mine.species).isolationM) {
            problems.push({ key: keys[j], id: other.id, reason: `${mine.id} at another library may be only ${Math.round(gap)} m away` });
          }
        }
      }
    }
  }
  return { problems, nearestM: Number.isFinite(nearestM) ? Math.round(nearestM) : null };
}

class BudgetError extends Error {
  constructor() { super("The round used all its questions."); }
}
