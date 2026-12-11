// The Scriptable script for quick add to watchlist, with the person's access code filled in.
// Run it from the home screen widget, Siri ("Add to watchlist"), the share sheet (a headline,
// a link or selected text), or by tapping it in Scriptable.

const BODY = String.raw`
// Desk: add a company to a watchlist in a few taps.
// Run from: the home-screen widget, Siri, the Share sheet (a headline or link), or Scriptable.

const API = ORIGIN + "/api/widget/quick";

async function call(method, query, body) {
  const req = new Request(API + (query || ""));
  req.method = method;
  req.headers = { Authorization: "Bearer " + CODE, "Content-Type": "application/json" };
  req.timeoutInterval = 45;
  if (body) req.body = JSON.stringify(body);
  let json = {};
  try { json = await req.loadJSON(); } catch (e) { throw new Error("Could not reach the Desk."); }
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
  const s = w.addText("Desk");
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

  let found = await call("GET", "?op=search&q=" + encodeURIComponent(input));
  while (!found.results.length) {
    input = await ask("Nothing found", "No company matched “" + found.query + "”. Try another name or the ticker.", input.length < 40 ? input : "");
    if (!input) { Script.complete(); return; }
    found = await call("GET", "?op=search&q=" + encodeURIComponent(input));
  }

  const labels = found.results.map((m) => m.name + " · " + m.ticker + (m.exchange ? " · " + m.exchange : "") + (m.on.length ? "  (on " + m.on.join(", ") + ")" : ""));
  const pick = await choose("Which one?", input.length > 40 ? "Found in what you shared: " + found.query : null, labels);
  if (pick === null) { Script.complete(); return; }
  const company = found.results[pick];

  const { lists } = await call("GET", "");
  if (!lists.length) throw new Error("There are no watchlists on the Desk yet. Make one there first.");
  const li = lists.length === 1 ? 0 : await choose("Add " + company.ticker + " to…", null, lists.map((l, i) => (i === 0 ? "★ " : "") + l.name + "  (" + l.count + ")"));
  if (li === null) { Script.complete(); return; }
  const list = lists[li];

  let tag = null;
  if (list.tags.length) {
    const ti = await choose("Tag it?", list.name, ["No tag"].concat(list.tags), "No tag");
    if (ti !== null && ti > 0) tag = list.tags[ti - 1];
  }

  const res = await call("POST", "", { ticker: company.ticker, watchlistId: list.id, tag: tag });
  if (config.runsWithSiri) Speech.speak(res.message);
  const n = new Notification();
  n.title = res.added ? "Added to watchlist" : "Already on the list";
  n.body = res.message;
  n.openURL = ORIGIN + "/companies?tab=watchlists";
  await n.schedule();
  if (!config.runsInActionExtension && !config.runsWithSiri) await say(res.added ? "Added ✓" : "Already there", res.message);
} catch (e) {
  await say("Couldn’t add it", e.message || String(e));
}
Script.complete();
`;

export function quickAddScript(code: string, origin: string): string {
  return `const CODE = ${JSON.stringify(code)};\nconst ORIGIN = ${JSON.stringify(origin)};\n${BODY}`;
}
