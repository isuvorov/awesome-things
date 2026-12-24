/**
 * Terminal column arithmetic. The published bin runs on Node, so `Bun.stringWidth` is not an
 * option; this covers what todo names actually contain — Latin, Cyrillic, CJK and emoji.
 * Everything here works on plain text: colour is applied after a line has been cut to size.
 */

/** Code point ranges a terminal draws two columns wide (East Asian Wide + emoji). */
const WIDE: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x115f],
  [0x231a, 0x231b],
  [0x2329, 0x232a],
  [0x23e9, 0x23ec],
  [0x23f0, 0x23f0],
  [0x23f3, 0x23f3],
  [0x25fd, 0x25fe],
  [0x2614, 0x2615],
  [0x2648, 0x2653],
  [0x267f, 0x267f],
  [0x2693, 0x2693],
  [0x26a1, 0x26a1],
  [0x26aa, 0x26ab],
  [0x26bd, 0x26be],
  [0x26c4, 0x26c5],
  [0x26ce, 0x26ce],
  [0x26d4, 0x26d4],
  [0x26ea, 0x26ea],
  [0x26f2, 0x26f3],
  [0x26f5, 0x26f5],
  [0x26fa, 0x26fa],
  [0x26fd, 0x26fd],
  [0x2705, 0x2705],
  [0x270a, 0x270b],
  [0x2728, 0x2728],
  [0x274c, 0x274c],
  [0x274e, 0x274e],
  [0x2753, 0x2755],
  [0x2757, 0x2757],
  [0x2795, 0x2797],
  [0x27b0, 0x27b0],
  [0x27bf, 0x27bf],
  [0x2b1b, 0x2b1c],
  [0x2b50, 0x2b50],
  [0x2b55, 0x2b55],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f004, 0x1f004],
  [0x1f0cf, 0x1f0cf],
  [0x1f18e, 0x1f18e],
  [0x1f191, 0x1f19a],
  [0x1f200, 0x1f251],
  [0x1f300, 0x1f64f],
  [0x1f680, 0x1f6ff],
  [0x1f7e0, 0x1f7eb],
  [0x1f90c, 0x1f9ff],
  [0x1fa70, 0x1faff],
  [0x20000, 0x3fffd],
];

/** Code points that take no column of their own: combining marks, ZWJ, variation selectors. */
const ZERO: ReadonlyArray<readonly [number, number]> = [
  [0x0300, 0x036f],
  [0x0483, 0x0489],
  [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff],
  [0x200b, 0x200f],
  [0x20d0, 0x20ff],
  [0xfe00, 0xfe0f],
  [0xfe20, 0xfe2f],
  [0x1f3fb, 0x1f3ff],
  [0xe0000, 0xe01ef],
];

function inRanges(cp: number, ranges: ReadonlyArray<readonly [number, number]>): boolean {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [from, to] = ranges[mid]!;
    if (cp < from) hi = mid - 1;
    else if (cp > to) lo = mid + 1;
    else return true;
  }
  return false;
}

/** Columns one code point takes on its own. */
export function codePointWidth(cp: number): number {
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (inRanges(cp, ZERO)) return 0;
  return inRanges(cp, WIDE) ? 2 : 1;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** User-perceived characters — `👍🏽` and `é` written as e + U+0301 are one each. */
export function graphemes(s: string): string[] {
  return Array.from(segmenter.segment(s), (part) => part.segment);
}

/**
 * A grapheme is as wide as its base character, except that U+FE0F (emoji presentation) turns a
 * narrow symbol like ☀ into a two-column emoji in every modern terminal.
 */
export function graphemeWidth(g: string): number {
  const base = g.codePointAt(0) ?? 0;
  const width = codePointWidth(base);
  if (width === 1 && g.includes('\uFE0F')) return 2;
  return width;
}

/** Columns a plain (colour-free) string takes. */
export function textWidth(s: string): number {
  let width = 0;
  for (const g of graphemes(s)) width += graphemeWidth(g);
  return width;
}

/** Cuts a plain string to `max` columns, ending in `…` when anything was dropped. */
export function truncate(s: string, max: number): string {
  if (max <= 0) return '';
  if (textWidth(s) <= max) return s;
  let out = '';
  let width = 0;
  for (const g of graphemes(s)) {
    const w = graphemeWidth(g);
    if (width + w > max - 1) break;
    out += g;
    width += w;
  }
  return `${out}\u2026`;
}

/** Pads a plain string with spaces up to `width` columns. */
export function padEnd(s: string, width: number): string {
  return s + ' '.repeat(Math.max(0, width - textWidth(s)));
}

/** CSI (colours, cursor) and OSC (hyperlinks) sequences — both cost no columns. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape sequences
const ESCAPE_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

/** OSC 8 terminal hyperlink: Cmd+click (iTerm2, Ghostty, WezTerm, kitty) opens `url`. */
export function hyperlink(url: string, text: string): string {
  // A control character inside the url would end the sequence early and print the rest.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters
  const safe = url.replace(/[\x00-\x1f\x7f]/g, '');
  return `\x1b]8;;${safe}\x1b\\${text}\x1b]8;;\x1b\\`;
}

const LINK_END = '\x1b]8;;\x1b\\';
/** An OSC 8 sequence with an empty url closes the link that is open. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching escape sequences
const LINK_CLOSE_RE = /^\x1b\]8;[^;]*;(?:\x07|\x1b\\)$/;

/** Removes every escape sequence — colours and hyperlinks. */
export function stripEscapes(s: string): string {
  return s.replace(ESCAPE_RE, '');
}

/**
 * Cuts an already coloured line to `width` columns. Escape sequences are copied through and
 * cost nothing; a line that had to be cut closes an open hyperlink and ends with a full reset,
 * so neither a colour nor a link opened before the cut bleeds into the next row.
 */
export function clip(line: string, width: number): string {
  let out = '';
  let used = 0;
  let pos = 0;
  let linkOpen = false;
  const cut = () => `${out}${linkOpen ? LINK_END : ''}\x1b[0m`;
  const take = (text: string): boolean => {
    for (const g of graphemes(text)) {
      const w = graphemeWidth(g);
      if (used + w > width) return false;
      out += g;
      used += w;
    }
    return true;
  };
  for (const match of line.matchAll(ESCAPE_RE)) {
    if (!take(line.slice(pos, match.index))) return cut();
    out += match[0];
    if (match[0].startsWith('\x1b]8;')) linkOpen = !LINK_CLOSE_RE.test(match[0]);
    pos = match.index + match[0].length;
  }
  return take(line.slice(pos)) ? out : cut();
}

/** Hard-breaks one word that is wider than the line. */
function breakWord(word: string, width: number): string[] {
  const parts: string[] = [];
  let part = '';
  let partWidth = 0;
  for (const g of graphemes(word)) {
    const w = graphemeWidth(g);
    if (partWidth + w > width && part) {
      parts.push(part);
      part = '';
      partWidth = 0;
    }
    part += g;
    partWidth += w;
  }
  if (part) parts.push(part);
  return parts;
}

/**
 * Word-wraps a plain string into lines of at most `width` columns. Whitespace runs collapse to
 * one space — a todo name is a title, not preformatted text.
 */
export function wrap(s: string, width: number): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  if (width <= 0) return [words.join(' ')];
  const lines: string[] = [];
  let line = '';
  let lineWidth = 0;
  for (const word of words) {
    const w = textWidth(word);
    const gap = line ? 1 : 0;
    if (lineWidth + gap + w <= width) {
      line += (gap ? ' ' : '') + word;
      lineWidth += gap + w;
      continue;
    }
    if (line) lines.push(line);
    if (w <= width) {
      line = word;
      lineWidth = w;
      continue;
    }
    const parts = breakWord(word, width);
    lines.push(...parts.slice(0, -1));
    line = parts.at(-1) ?? '';
    lineWidth = textWidth(line);
  }
  if (line) lines.push(line);
  return lines;
}
