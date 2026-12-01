// Turns the Report's plain text into a small tree of blocks that the UI renders
// as React elements; nothing here is ever injected as HTML. The Agent writes
// plain text with Markdown-like headings and lists and `[n]` Citation markers
// (ADR 0004). Anything else is kept as text. This is deliberately not a
// Markdown parser: it understands only what a Report needs.

export type Inline =
  | { type: 'text'; text: string }
  // `first` marks the first Citation of each Source, which the Sources list links back to.
  | { type: 'citation'; number: number; first: boolean };

export type Block =
  | { type: 'heading'; level: HeadingLevel; content: Inline[] }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] };

export type HeadingLevel = 2 | 3 | 4 | 5 | 6;

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const UNORDERED_ITEM = /^\s*[-*•]\s+(.*)$/;
const ORDERED_ITEM = /^\s*\d+[.)]\s+(.*)$/;
// `[3]` or `[3, 5]`; a marker still being streamed, such as `[3`, is text.
const CITATIONS = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

type RawBlock =
  | { type: 'heading'; depth: number; text: string }
  | { type: 'paragraph'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: string[] };

export function parseReport(text: string): Block[] {
  const cited = new Set<number>();
  const inline = (raw: string) => parseInline(raw, cited);
  const rebase = headingRebaser();

  return splitBlocks(text).map((block): Block => {
    switch (block.type) {
      case 'heading':
        return { type: 'heading', level: rebase(block.depth), content: inline(block.text) };
      case 'paragraph':
        return { type: 'paragraph', content: inline(block.lines.join(' ')) };
      case 'list':
        return { type: 'list', ordered: block.ordered, items: block.items.map(inline) };
    }
  });
}

// The Source numbers the Report cites, so the Sources list knows which have a Citation to go back to.
export function citedSources(blocks: Block[]): Set<number> {
  const numbers = new Set<number>();
  const visit = (content: Inline[]) => {
    for (const part of content) if (part.type === 'citation') numbers.add(part.number);
  };
  for (const block of blocks) {
    if (block.type === 'list') block.items.forEach(visit);
    else visit(block.content);
  }
  return numbers;
}

function splitBlocks(text: string): RawBlock[] {
  const blocks: RawBlock[] = [];
  let current: RawBlock | undefined;
  // A list may have blank lines between its items; anything else after one ends it.
  let afterBlankLine = false;
  const close = () => {
    if (current) blocks.push(current);
    current = undefined;
  };

  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (line.trim() === '') {
      if (current?.type === 'list') afterBlankLine = true;
      else close();
      continue;
    }
    const continuesBlock = !afterBlankLine;
    afterBlankLine = false;
    const heading = HEADING.exec(line);
    if (heading?.[1] && heading[2] !== undefined) {
      close();
      blocks.push({ type: 'heading', depth: heading[1].length, text: heading[2] });
      continue;
    }
    const unordered = UNORDERED_ITEM.exec(line);
    const ordered = unordered ? null : ORDERED_ITEM.exec(line);
    const item = unordered ?? ordered;
    if (item) {
      const isOrdered = ordered !== null;
      if (current?.type !== 'list' || current.ordered !== isOrdered) {
        close();
        current = { type: 'list', ordered: isOrdered, items: [] };
      }
      current.items.push(item[1] ?? '');
      continue;
    }
    // A line that is not a new item continues the list item or paragraph above.
    if (current?.type === 'list' && continuesBlock) {
      const last = current.items.length - 1;
      current.items[last] = `${current.items[last]} ${line.trim()}`;
    } else if (current?.type === 'paragraph' && continuesBlock) {
      current.lines.push(line.trim());
    } else {
      close();
      current = { type: 'paragraph', lines: [line.trim()] };
    }
  }
  close();
  return blocks;
}

// Maps the Agent's heading depths onto h2–h6 so the Report starts at h2 and
// never skips a level: a heading is one level below the nearest shallower
// heading before it, whatever depth the Agent gave it.
function headingRebaser() {
  const open: number[] = [];
  return (depth: number): HeadingLevel => {
    while (open.length > 0 && (open.at(-1) ?? 0) >= depth) open.pop();
    open.push(depth);
    return Math.min(open.length + 1, 6) as HeadingLevel;
  };
}

function parseInline(text: string, cited: Set<number>): Inline[] {
  const parts: Inline[] = [];
  let last = 0;
  const pushText = (value: string) => {
    if (value) parts.push({ type: 'text', text: stripEmphasis(value) });
  };
  for (const match of text.matchAll(CITATIONS)) {
    pushText(text.slice(last, match.index));
    for (const number of (match[1] ?? '').split(',').map((n) => Number(n.trim()))) {
      parts.push({ type: 'citation', number, first: !cited.has(number) });
      cited.add(number);
    }
    last = match.index + match[0].length;
  }
  pushText(text.slice(last));
  return parts;
}

// Models often bold words with `**`; the markers would only be noise as text.
function stripEmphasis(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '$1');
}
