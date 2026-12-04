// Rich headline (v1.2.0): a tiny, safe mark-up for the plain-text headline field, so a headline can
// carry per-line layout and an accent word without letting anybody type HTML.
//
//   "Paul Fara\nKemp *M'Bow*"   ->  <span class="hero-line">Paul Fara</span>
//                                   <span class="hero-line">Kemp <em class="hero-accent">M'Bow</em></span>
//
//   newline    a new line (<span class="hero-line">, display:block in the module CSS)
//   *word*     accent  (<em class="hero-accent">; colour via --hero-headline-accent, else --hero-accent)
//   **word**   strong  (<strong class="hero-strong">)
//   \*         a literal asterisk
//
// Why mark-up and not HTML: the author can never inject a tag, so there is nothing to sanitise away.
// The output is built from text segments that Astro escapes. An unclosed or space-padded marker
// ("5 * 3") stays literal. No nesting. Blank lines are dropped and each line is trimmed.
// Pure functions, no Astro dependency (unit-tested).

export type HeadlineSegmentKind = "text" | "accent" | "strong";
export interface HeadlineSegment { kind: HeadlineSegmentKind; text: string }
export type HeadlineLine = HeadlineSegment[];

const TOKEN = /\\\*|\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=[^\s*])(.+?)(?<=[^\s*])\*/g;

/** One line of rich text -> segments. */
export function parseHeadlineLine(line: string): HeadlineLine {
  const out: HeadlineLine = [];
  let last = 0;
  const push = (kind: HeadlineSegmentKind, text: string) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === "text" && kind === "text") prev.text += text;
    else out.push({ kind, text });
  };
  for (const m of line.matchAll(TOKEN)) {
    push("text", line.slice(last, m.index));
    if (m[0] === "\\*") push("text", "*");
    else if (m[1] !== undefined) push("strong", m[1]);
    else push("accent", m[2]);
    last = (m.index ?? 0) + m[0].length;
  }
  push("text", line.slice(last));
  return out;
}

/** Whole headline -> lines of segments (split on newline, trimmed, blank lines dropped). */
export function parseRichHeadline(headline: string | null | undefined): HeadlineLine[] {
  return String(headline ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseHeadlineLine);
}

/** The headline with the mark-up removed, lines joined by a space. For <title>, og:title, JSON-LD, aria-label. */
export function plainHeadline(headline: string | null | undefined, joiner = " "): string {
  return parseRichHeadline(headline)
    .map((line) => line.map((s) => s.text).join(""))
    .join(joiner);
}
