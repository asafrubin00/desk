// The Scriptable script for quick add to watchlist, with the person's access code filled in.
// Run it from the home screen widget, Siri ("Add to watchlist"), the share sheet (a headline,
// a link or selected text), or by tapping it in Scriptable.

const BODY = String.raw`
// Desk: add a company to a watchlist in a few taps.
// Run from: the home-screen widget, Siri, the Share sheet (a headline or link), or Scriptable.

// Every Desk this script adds to: this one first, then any in MORE_DESKS.
const DESKS = [{ name: NAME, origin: ORIGIN, code: CODE }].concat(typeof MORE_DESKS === "undefined" ? [] : MORE_DESKS);

async function call(desk, method, query, body) {
  const req = new Request(desk.origin + "/api/widget/quick" + (query || ""));
  req.method = method;
  req.headers = { Authorization: "Bearer " + desk.code, "Content-Type": "application/json" };
  req.timeoutInterval = 45;
  if (body) req.body = JSON.stringify(body);
  let json = {};
  try { json = await req.loadJSON(); } catch (e) { throw new Error("Could not reach " + (DESKS.length > 1 ? desk.name : "the Desk") + "."); }
  if (req.response.statusCode >= 400) throw new Error(json.error || ("Error " + req.response.statusCode));
  return json;
}

async function say(title, message) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  a.addAction("OK");
  await a.presentAlert();
}

async function choose(title, message, options, cancel) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  for (const o of options) a.addAction(o);
  a.addCancelAction(cancel || "Cancel");
  const i = await a.presentSheet();
  return i < 0 ? null : i;
}

async function ask(title, message, value) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  a.addTextField("Company name or ticker", value || "");
  a.addAction("Search");
  a.addCancelAction("Cancel");
  const i = await a.presentAlert();
  return i < 0 ? null : a.textFieldValue(0).trim();
}

async function askName() {
  const a = new Alert();
  a.title = "New list";
  a.message = "A list with the same name is used if there is one.";
  a.addTextField("List name", "");
  a.addAction("Create and add");
  a.addCancelAction("Cancel");
  const i = await a.presentAlert();
  return i < 0 ? null : a.textFieldValue(0).trim().slice(0, 60);
}

// A tiny home-screen widget: tap it to run this script.
if (config.runsInWidget) {
  const w = new ListWidget();
  w.backgroundColor = new Color("#111315");
  w.url = "scriptable:///run/" + encodeURIComponent(Script.name());
  const t = w.addText("＋");
  t.font = Font.boldSystemFont(30);
  t.textColor = new Color("#e8e6e1");
  w.addSpacer(4);
  const l = w.addText("Add to watchlist");
  l.font = Font.semiboldSystemFont(13);
  l.textColor = new Color("#e8e6e1");
  const s = w.addText(DESKS.length > 1 ? DESKS.map((d) => d.name).join(" · ") : NAME);
  s.font = Font.systemFont(10);
  s.textColor = new Color("#958f80");
  Script.setWidget(w);
  Script.complete();
  return;
}

try {
  // What we were given: shared text or link, a Shortcuts input, or nothing (then ask).
  let input = (args.plainTexts && args.plainTexts[0]) || (args.urls && args.urls[0]) || args.shortcutParameter || (args.queryParameters && args.queryParameters.q) || "";
  if (typeof input !== "string") input = String(input);
  input = input.trim();
  if (!input) input = await ask("Add to watchlist", "Which company?");
  if (!input) { Script.complete(); return; }

  let found = await call(DESKS[0], "GET", "?op=search&q=" + encodeURIComponent(input));
  while (!found.results.length) {
    input = await ask("Nothing found", "No company matched “" + found.query + "”. Try another name or the ticker.", input.length < 40 ? input : "");
    if (!input) { Script.complete(); return; }
    found = await call(DESKS[0], "GET", "?op=search&q=" + encodeURIComponent(input));
  }

  const labels = found.results.map((m) => m.name + " · " + m.ticker + (m.exchange ? " · " + m.exchange : "") + (m.on.length ? "  (on " + m.on.join(", ") + ")" : ""));
  const pick = await choose("Which one?", input.length > 40 ? "Found in what you shared: " + found.query : null, labels);
  if (pick === null) { Script.complete(); return; }
  const company = found.results[pick];

  // The lists on every Desk, in one choice; a Desk that can't be reached is left out.
  const many = DESKS.length > 1;
  const lists = [];
  const missed = [];
  for (const desk of DESKS) {
    try {
      const r = await call(desk, "GET", "");
      r.lists.forEach((l, i) => lists.push(Object.assign({}, l, { desk: desk, first: i === 0 })));
    } catch (e) {
      if (!many) throw e;
      missed.push(desk.name);
    }
  }
  // Then "New list…" on each Desk that answered.
  const reached = DESKS.filter((d) => !missed.includes(d.name));
  if (!reached.length) throw new Error("Could not reach " + missed.join(" or ") + ".");
  const news = reached.map((d) => ({ desk: d, isNew: true }));
  const options = lists.concat(news);
  const li = !lists.length && news.length === 1 ? 0 : await choose("Add " + company.ticker + " to…", missed.length ? "Not reachable just now: " + missed.join(", ") : null, options.map((l) => l.isNew ? "＋ New list" + (many ? " on " + l.desk.name : "") + "…" : (l.first ? "★ " : "") + (many ? l.desk.name + " · " : "") + l.name + "  (" + l.count + ")"));
  if (li === null) { Script.complete(); return; }
  const list = options[li];

  let body;
  if (list.isNew) {
    const name = await askName();
    if (!name) { Script.complete(); return; }
    body = { ticker: company.ticker, newList: name };
  } else {
    let tag = null;
    if (list.tags.length) {
      const ti = await choose("Tag it?", list.name, ["No tag"].concat(list.tags), "No tag");
      if (ti !== null && ti > 0) tag = list.tags[ti - 1];
    }
    body = { ticker: company.ticker, watchlistId: list.id, tag: tag };
  }

  const res = await call(list.desk, "POST", "", body);
  if (config.runsWithSiri) Speech.speak(res.message);
  const n = new Notification();
  n.title = res.added ? "Added to watchlist" : "Already on the list";
  n.body = res.message;
  n.openURL = list.desk.origin + "/companies?tab=watchlists";
  await n.schedule();
  if (!config.runsInActionExtension && !config.runsWithSiri) await say(res.added ? "Added ✓" : "Already there", res.message);
} catch (e) {
  await say("Couldn’t add it", e.message || String(e));
}
Script.complete();
`;

export interface OtherDesk {
  name: string;
  origin: string;
  code: string;
}

/**
 * The script for this Desk. `more` adds other Desks the same script can add to: their lists
 * then show in the same choice, by Desk name. Each keeps its own access code.
 */
export function quickAddScript(code: string, origin: string, opts: { name?: string; more?: OtherDesk[] } = {}): string {
  const head = [`const CODE = ${JSON.stringify(code)};`, `const ORIGIN = ${JSON.stringify(origin)};`, `const NAME = ${JSON.stringify(opts.name?.trim() || 'Desk')};`];
  if (opts.more?.length) head.push(`const MORE_DESKS = ${JSON.stringify(opts.more.map((d) => ({ name: d.name.trim() || 'Other Desk', origin: d.origin.replace(/\/+$/, ''), code: d.code })))};`);
  return `${head.join('\n')}\n${BODY}`;
}

/** Reads the address and access code out of a quick-add script made by any Desk. */
export function readQuickAddScript(text: string): { origin: string; code: string; name: string | null } | null {
  // Any Desk's code: each Desk has its own prefix.
  const code = text.match(/const CODE = "([A-Za-z]{2,5}_[A-Za-z0-9_-]{20,64})"/)?.[1];
  const origin = text.match(/const ORIGIN = "(https:\/\/[^"\s]+)"/)?.[1];
  if (!code || !origin) return null;
  return { code, origin, name: text.match(/const NAME = "([^"]*)"/)?.[1] ?? null };
}
