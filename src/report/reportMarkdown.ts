import { parseReport, type Block, type Inline } from '../sidepanel/reportMarkup';
import type { RunOf } from '../shared/run';
import { domainOf, sourcesOf } from '../shared/sources';

// The Report as Markdown for the user's notes: the question as the title, the
// Report with its Citations as `[n]`, and a numbered Sources list that the
// numbers point to. Built from the same parse as the rendered Report, so the
// two always agree on headings, lists and Citations.
export function reportToMarkdown(run: RunOf<'writing' | 'done'>): string {
  // The question is the h1, so the Report's own headings start at h2.
  const { blocks } = parseReport(run.report, 2);
  const parts = [`# ${oneLine(run.question)}`, ...blocks.map(blockToMarkdown)];

  const sources = sourcesOf(run);
  if (sources.length > 0) {
    parts.push(
      '## Sources',
      sources
        .map(
          (source) =>
            `${source.number}. [${escapeLinkText(oneLine(source.title))}](<${source.url}>) (${domainOf(source.url)})`,
        )
        .join('\n'),
    );
  }
  return `${parts.join('\n\n')}\n`;
}

function blockToMarkdown(block: Block): string {
  switch (block.type) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${inlineToMarkdown(block.content)}`;
    case 'paragraph':
      return inlineToMarkdown(block.content);
    case 'list':
      return block.items
        .map((item, index) => `${block.ordered ? `${index + 1}.` : '-'} ${inlineToMarkdown(item)}`)
        .join('\n');
  }
}

function inlineToMarkdown(content: Inline[]): string {
  return content.map((part) => (part.type === 'text' ? part.text : `[${part.number}]`)).join('');
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const escapeLinkText = (text: string) => text.replace(/[[\]\\]/g, '\\$&');

// A file name for the download, from the question: letters and digits of any
// language, joined by hyphens.
export function markdownFileName(question: string): string {
  const slug = question
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return `${slug || 'report'}.md`;
}
