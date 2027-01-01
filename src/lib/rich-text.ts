/*
 * How a formatted answer is saved: plain text, one line per paragraph, with small marks.
 *   # Title   ## Heading   ### Subheading   > quote   - bullet   1. numbered   - [ ] to do   - [x] done
 *   **bold**  *italic*  <u>underline</u>  ~~struck~~  [link](address)  <br> line break inside a paragraph
 * A \ in front of any of these means the character itself. Only answers marked `rich` are read this way;
 * older ones and AI drafts are shown exactly as typed.
 */
export type FormatMark = { type: string; attrs?: Record<string, unknown> };
export type FormatNode = { type: string; attrs?: Record<string, unknown>; content?: FormatNode[]; text?: string; marks?: FormatMark[] };

type Seg = { text: string; href?: string };
const TOKEN = new RegExp(`\\[((?:\\\\.|[^\\]\\\\\\n])+)\\]\\((https?:\\/\\/[^\\s)]+)\\)|(https?:\\/\\/[^\\s<>"]+)`, "g");
const sticky = new RegExp(TOKEN.source, "y");
/** Web pages only. */
export const safeLink = (href: unknown): href is string =>
  typeof href === "string" && /^https?:\/\//i.test(href);

function links(s: string): Seg[] {
  const out: Seg[] = [];
  let at = 0;
  const text = (t: string) => {
    if (!t) return;
    const last = out.at(-1);
    if (last && !last.href) last.text += t;
    else out.push({ text: t });
  };
  for (const m of s.matchAll(TOKEN)) {
    text(s.slice(at, m.index));
    at = m.index! + m[0].length;
    if (m[1]) out.push({ text: m[1].replace(/\\(.)/g, "$1"), href: m[2] });
    else {
      // Full stops, commas and a closing bracket after a pasted address belong to the sentence.
      let url = m[3];
      const tail = url.match(/[.,;:!?'’]+$/)?.[0] ?? "";
      url = url.slice(0, url.length - tail.length);
      let close = "";
      while (url.endsWith(")") && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) {
        url = url.slice(0, -1);
        close += ")";
      }
      out.push({ text: url, href: url });
      text(close + tail);
    }
  }
  text(s.slice(at));
  return out;
}
const linkToken = (label: string, href: string) =>
  `[${label.replace(/\s*\n\s*/g, " ").replace(/([\\\]])/g, "\\$1")}](${href.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20")})`;

const TOGGLES: [string, string][] = [["bold", "**"], ["italic", "*"], ["strike", "~~"]];
const LIST = /^( *)(?:- \[([ xX])\] |- |(\d{1,6})\. )(.*)$/;
const BLOCK = /^\s*(?:#{1,3} |> |- |\d{1,6}\. )/;

// Reading
function parseInline(s: string): FormatNode[] {
  const out: FormatNode[] = [];
  const on = new Set<string>();
  let buf = "";
  const put = (text: string, href?: string) => {
    if (!text) return;
    const marks: FormatMark[] = [...[...on].map((type) => ({ type })), ...(href ? [{ type: "link", attrs: { href } }] : [])];
    out.push({ type: "text", text, ...(marks.length ? { marks } : {}) });
  };
  const flush = () => {
    put(buf);
    buf = "";
  };
  for (let i = 0; i < s.length; ) {
    if (s[i] === "\\" && i + 1 < s.length) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (s[i] === "[" || s[i] === "h") {
      sticky.lastIndex = i;
      const m = sticky.exec(s);
      if (m) {
        flush();
        for (const seg of links(m[0])) put(seg.text, seg.href);
        i += m[0].length;
        continue;
      }
    }
    if (s.startsWith("<br>", i)) {
      flush();
      out.push({ type: "hardBreak" });
      i += 4;
      continue;
    }
    const tag = s.startsWith("<u>", i) ? "<u>" : s.startsWith("</u>", i) ? "</u>" : "";
    if (tag && (tag === "<u>" ? !on.has("underline") && s.includes("</u>", i) : on.has("underline"))) {
      flush();
      if (tag === "<u>") on.add("underline");
      else on.delete("underline");
      i += tag.length;
      continue;
    }
    const t = TOGGLES.find(([, d]) => s.startsWith(d, i));
    // One that never closes is just that character.
    if (t && (on.has(t[0]) || s.includes(t[1], i + t[1].length))) {
      flush();
      if (!on.delete(t[0])) on.add(t[0]);
      i += t[1].length;
      continue;
    }
    buf += s[i++];
  }
  flush();
  return out;
}
const para = (s: string): FormatNode => {
  const content = parseInline(s);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
};
function parseList(lines: string[], from: number, depth: number): [FormatNode, number] {
  const kind = (m: RegExpMatchArray) => (m[2] ? "taskList" : m[3] ? "orderedList" : "bulletList");
  const first = lines[from].match(LIST)!;
  const type = kind(first);
  const items: FormatNode[] = [];
  let i = from;
  while (i < lines.length) {
    const m = lines[i].match(LIST);
    if (!m) break;
    const d = Math.floor(m[1].length / 2);
    if (d < depth) break;
    if (d > depth && items.length) {
      const [sub, next] = parseList(lines, i, depth + 1);
      items.at(-1)!.content!.push(sub);
      i = next;
      continue;
    }
    if (kind(m) !== type) break;
    items.push({
      type: type === "taskList" ? "taskItem" : "listItem",
      ...(type === "taskList" ? { attrs: { checked: m[2] !== " " } } : {}),
      content: [para(m[4])],
    });
    i++;
  }
  return [{ type, ...(type === "orderedList" ? { attrs: { start: Number(first[3]) } } : {}), content: items }, i];
}
export function toDoc(s: string): FormatNode {
  const lines = s.replace(/\r\n?/g, "\n").split("\n");
  const out: FormatNode[] = [];
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    let m = line.match(/^(#{1,3}) (.*)$/);
    if (m) {
      const content = parseInline(m[2]);
      out.push({ type: "heading", attrs: { level: m[1].length }, ...(content.length ? { content } : {}) });
      i++;
      continue;
    }
    if (line.startsWith("> ")) {
      const content: FormatNode[] = [];
      while (lines[i]?.startsWith("> ")) content.push(para(lines[i++].slice(2)));
      out.push({ type: "blockquote", content });
      continue;
    }
    m = line.match(LIST);
    if (m && !m[1]) {
      const [list, next] = parseList(lines, i, 0);
      out.push(list);
      i = next;
      continue;
    }
    out.push(para(line));
    i++;
  }
  return { type: "doc", content: out };
}

// Writing
const esc = (t: string) => t.replace(/\\|\*|~(?=~|$)|(?<=~|^)~|<(?=\/?u>|br>)/g, "\\$&");
function inline(nodes: FormatNode[] = []): string {
  const runs = nodes.flatMap((n) => {
    if (n.type === "hardBreak") return [{ text: "", href: "", on: [] as string[], br: true }];
    const href = String(n.marks?.find((m) => m.type === "link")?.attrs?.href ?? "");
    const on = (n.marks ?? []).map((m) => m.type).filter((t) => t !== "link");
    return (href ? [{ text: n.text ?? "", href }] : links(n.text ?? "")).map((x) => ({ text: x.text, href: x.href ?? "", on, br: false }));
  });
  let out = "";
  let on = new Set<string>();
  const turn = (want: string[]) => {
    if (on.has("underline") && !want.includes("underline")) out += "</u>";
    for (const [t, d] of TOGGLES) if (on.has(t) !== want.includes(t)) out += d;
    if (!on.has("underline") && want.includes("underline")) out += "<u>";
    on = new Set(want);
  };
  runs.forEach((r, i) => {
    if (r.br) {
      out += "<br>";
      return;
    }
    turn(r.on);
    const next = runs[i + 1];
    const whole = links(r.href);
    const bare =
      r.text === r.href && !r.on.length && (!next || (!next.on.length && !next.br && /^\s/.test(next.text))) && whole.length === 1 && whole[0].href === r.href;
    out += !r.href ? esc(r.text) : bare ? r.href : linkToken(r.text, r.href);
  });
  turn([]);
  return out;
}
function writeList(list: FormatNode, depth: number, out: string[]) {
  let n = Number(list.attrs?.start ?? 1) || 1;
  for (const item of list.content ?? []) {
    const mark = item.type === "taskItem" ? `- [${item.attrs?.checked ? "x" : " "}] ` : list.type === "orderedList" ? `${n++}. ` : "- ";
    const [head, ...rest] = item.content ?? [];
    out.push("  ".repeat(depth) + mark + inline(head?.content));
    for (const x of rest) if (/List$/.test(x.type)) writeList(x, depth + 1, out);
  }
}
export function fromDoc(doc: FormatNode): string {
  const out: string[] = [];
  let before = "";
  for (const b of doc.content ?? []) {
    if (b.type === before && b.type === "blockquote") out.push("");
    before = b.type;
    if (b.type === "heading") out.push(`${"#".repeat(Number(b.attrs?.level) || 1)} ${inline(b.content)}`);
    else if (b.type === "blockquote") for (const p of b.content ?? []) out.push(`> ${inline(p.content)}`);
    else if (/List$/.test(b.type)) writeList(b, 0, out);
    else {
      const t = inline(b.content);
      out.push(BLOCK.test(t) ? `\\${t}` : t);
    }
  }
  return out.join("\n").replace(/\n+$/, "");
}

/** The words only, for places that can't show formatting. */
export function plainText(s?: string | null): string {
  if (!s) return "";
  const words = (n: FormatNode): string => (n.type === "hardBreak" ? "\n" : (n.text ?? (n.content ?? []).map(words).join("")));
  const list = (l: FormatNode, depth: number): string[] => {
    let n = Number(l.attrs?.start ?? 1);
    return (l.content ?? []).flatMap((it) => [
      `${"  ".repeat(depth)}${it.type === "taskItem" ? (it.attrs?.checked ? "☑" : "☐") : l.type === "orderedList" ? `${n++}.` : "•"} ${words(it.content![0])}`,
      ...it.content!.slice(1).flatMap((x) => list(x, depth + 1)),
    ]);
  };
  return toDoc(s)
    .content!.flatMap((b) => (/List$/.test(b.type) ? list(b, 0) : b.type === "blockquote" ? b.content!.map(words) : [words(b)]))
    .join("\n");
}

/** Text with no marks: one paragraph per line, every character as it is. */
export const plainDoc = (s: string): FormatNode => ({
  type: "doc",
  content: s.replace(/\r\n?/g, "\n").split("\n").map((l) => (l ? { type: "paragraph", content: [{ type: "text", text: l }] } : { type: "paragraph" })),
});
