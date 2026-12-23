// The Scriptable script for the phone widget, with the person's access code filled in.
// Scriptable (free on the App Store) runs it as a home-screen widget: it fetches the
// feed, draws the chart, and keeps a copy for when the phone is offline.

const BODY = String.raw`
// Desk: the portfolio's return since its first trade, against the S&P 500.
// Small, medium or large widget, and extra large on iPad. Tap opens the Desk.

const FEED = ORIGIN + "/api/widget/performance";
const INK = new Color("#e8e6e1"), MUTED = new Color("#8e8b84"), RULE = new Color("#343a40"), BG = new Color("#111315");
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), "desk-widget.json");

async function load() {
  try {
    const req = new Request(FEED);
    req.headers = { Authorization: "Bearer " + CODE };
    req.timeoutInterval = 60;
    const json = await req.loadJSON();
    if (req.response.statusCode === 401) return { error: "Access code not valid. Create a new one on the Desk." };
    if (req.response.statusCode !== 200) throw new Error(json.error || "HTTP " + req.response.statusCode);
    fm.writeString(cachePath, JSON.stringify(json));
    return json;
  } catch (e) {
    if (fm.fileExists(cachePath)) {
      const old = JSON.parse(fm.readString(cachePath));
      old.offline = true;
      return old;
    }
    return { error: "Could not reach the Desk." };
  }
}

const pct = (r) => (r === null || r === undefined ? "-" : (r >= 0 ? "+" : "−") + Math.abs(r * 100).toFixed(1) + "%");
const time = (iso) => { const d = new Date(iso); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); };

function chart(lines, w, h) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  let lo = 0, hi = 0, n = 0;
  for (const l of lines) { n = Math.max(n, l.points.length); for (const p of l.points) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); } }
  if (hi - lo < 0.01) { hi += 0.005; lo -= 0.005; }
  const pad = 4;
  const y = (v) => pad + (hi - v) / (hi - lo) * (h - 2 * pad);
  const x = (i) => pad + (n <= 1 ? 0 : i / (n - 1)) * (w - 2 * pad - 4);
  const zero = new Path();
  zero.move(new Point(0, y(0)));
  zero.addLine(new Point(w, y(0)));
  ctx.addPath(zero);
  ctx.setStrokeColor(RULE);
  ctx.setLineWidth(1);
  ctx.strokePath();
  // Benchmark first so the books sit on top.
  const order = lines.slice().sort((a, b) => (a.key === "sp500" ? -1 : b.key === "sp500" ? 1 : 0));
  for (const l of order) {
    const off = n - l.points.length;
    const path = new Path();
    l.points.forEach((p, i) => { const pt = new Point(x(i + off), y(p[1])); if (i === 0) path.move(pt); else path.addLine(pt); });
    ctx.addPath(path);
    ctx.setStrokeColor(new Color(l.color));
    ctx.setLineWidth(l.key === "sp500" ? 1.5 : 2.2);
    ctx.strokePath();
    const last = l.points[l.points.length - 1];
    if (last) { ctx.setFillColor(new Color(l.color)); ctx.fillEllipse(new Rect(x(n - 1) - 2.5, y(last[1]) - 2.5, 5, 5)); }
  }
  return ctx.getImage();
}

// iPad widgets come in several sizes, by screen: [small side, medium width, extra-large width], from
// Apple's widget guidelines. A large one is as tall as it is wide. Unknown screens get the smallest.
const IPADS = {
  "744x1133": [141, 305.5, 634.5], "768x1024": [141, 305.5, 634.5], "810x1080": [146, 320.5, 669], "834x1112": [150, 327.5, 682],
  "820x1180": [155, 342, 715.5], "834x1194": [155, 342, 715.5], "954x1373": [162, 350, 726], "970x1389": [162, 350, 726],
  "1024x1366": [170, 378.5, 795], "1192x1590": [188, 412, 860],
};

// The chart's size: what the widget leaves after the margins, the heading and n legend rows.
function chartSize(fam, n) {
  if (!Device.isPad()) return fam === "small" ? [128, 52] : fam === "medium" ? [170, 104] : [300, 190];
  const s = Device.screenSize();
  const [small, wide, xl] = IPADS[Math.min(s.width, s.height) + "x" + Math.max(s.width, s.height)] || IPADS["744x1133"];
  const size = fam === "small" ? [small - 28, small - 52 - n * 16] : fam === "medium" ? [wide - 164, small - 46] : fam === "large" ? [wide - 28, wide - 76 - n * 23] : [xl - 268, wide - 50];
  return size.map(Math.floor);
}

function monthHeader(stack, since) {
  const hdr = stack.addStack();
  hdr.addSpacer();
  const a = hdr.addText("Since " + since);
  a.textColor = MUTED; a.font = Font.systemFont(10);
  hdr.addSpacer(10);
  const b = hdr.addText("1 month");
  b.textColor = MUTED; b.font = Font.systemFont(10);
}

function legendRow(stack, l, withMonth, size) {
  const row = stack.addStack();
  row.centerAlignContent();
  const dot = row.addText("●");
  dot.textColor = new Color(l.color);
  dot.font = Font.systemFont(size - 2);
  row.addSpacer(4);
  const name = row.addText(l.label);
  name.textColor = MUTED;
  name.font = Font.mediumSystemFont(size);
  name.lineLimit = 1;
  row.addSpacer();
  const v = row.addText(pct(l.ret));
  v.textColor = INK;
  v.font = Font.semiboldSystemFont(size);
  if (withMonth) {
    row.addSpacer(10);
    const m = row.addText(pct(l.month));
    m.textColor = MUTED;
    m.font = Font.mediumSystemFont(size - 1);
    m.rightAlignText();
  }
}

async function build() {
  const data = await load();
  // Extra large is an iPad size; anywhere else it gets the large layout.
  const fam = config.widgetFamily === "extraLarge" && !Device.isPad() ? "large" : config.widgetFamily || "medium";
  const w = new ListWidget();
  w.backgroundColor = BG;
  w.setPadding(12, 14, 12, 14);
  w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  w.url = data.link || ORIGIN;
  const head = w.addStack();
  head.centerAlignContent();
  const since = data.startLabel ? "since " + data.startLabel : "";
  const t = head.addText(fam === "small" ? (since ? "Since " + data.startLabel : "Desk") : "Desk" + (since ? " \u00B7 " + since : ""));
  t.textColor = INK;
  t.font = Font.semiboldSystemFont(fam === "small" ? 11 : 12);
  head.addSpacer();
  if (data.asOf) {
    const s = head.addText((data.offline ? "offline " : "") + time(data.asOf));
    s.textColor = MUTED;
    s.font = Font.systemFont(10);
  }
  w.addSpacer(6);
  if (data.error) {
    const e = w.addText(data.error);
    e.textColor = MUTED;
    e.font = Font.systemFont(12);
    return w;
  }
  const lines = data.lines || [];
  const [cw, ch] = chartSize(fam, lines.length);
  if (fam === "large") {
    const img = w.addImage(chart(lines, cw, ch));
    img.imageSize = new Size(cw, ch);
    w.addSpacer(10);
    monthHeader(w, data.startLabel);
    w.addSpacer(4);
    for (const l of lines) { legendRow(w, l, true, 14); w.addSpacer(5); }
  } else if (fam === "small") {
    const img = w.addImage(chart(lines, cw, ch));
    img.imageSize = new Size(cw, ch);
    w.addSpacer(6);
    for (const l of lines) { legendRow(w, l, false, 11); w.addSpacer(2); }
  } else if (fam === "extraLarge") {
    const body = w.addStack();
    body.centerAlignContent();
    const img = body.addImage(chart(lines, cw, ch));
    img.imageSize = new Size(cw, ch);
    body.addSpacer(20);
    const leg = body.addStack();
    leg.layoutVertically();
    monthHeader(leg, data.startLabel);
    leg.addSpacer(8);
    for (const l of lines) { legendRow(leg, l, true, 15); leg.addSpacer(10); }
  } else {
    const body = w.addStack();
    body.centerAlignContent();
    const img = body.addImage(chart(lines, cw, ch));
    img.imageSize = new Size(cw, ch);
    body.addSpacer(12);
    const leg = body.addStack();
    leg.layoutVertically();
    for (const l of lines) { legendRow(leg, l, false, 12); leg.addSpacer(6); }
  }
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
`;

export function widgetScript(code: string, origin: string): string {
  return `const CODE = ${JSON.stringify(code)};\nconst ORIGIN = ${JSON.stringify(origin)};\n${BODY}`;
}
