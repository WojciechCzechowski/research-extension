import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import type { Run } from '../shared/run';
import { domainOf, sourcesOf, type Source } from '../shared/sources';
import { ErrorBoundary } from './ErrorBoundary';
import { citedSources, parseReport, type Block, type Inline } from './reportMarkup';

type ReportRun = Extract<Run, { status: 'writing' | 'done' }>;

// The Report and its Sources, as it streams and once it is done. It is busy
// while streaming and never announced word by word (ADR 0011). If it can't be
// rendered, its plain text is shown with a Copy button instead.
export function Report({ run }: { run: ReportRun }) {
  return (
    <ErrorBoundary fallback={<PlainReport run={run} />}>
      <RenderedReport run={run} />
    </ErrorBoundary>
  );
}

// Ids for in-page links between Citations and Sources, unique to this Report.
function useLinkIds() {
  const prefix = useId().replace(/[^\w-]/g, '');
  return {
    citation: (number: number) => `${prefix}-citation-${number}`,
    source: (number: number) => `${prefix}-source-${number}`,
  };
}
type LinkIds = ReturnType<typeof useLinkIds>;

function RenderedReport({ run }: { run: ReportRun }) {
  const ids = useLinkIds();
  const blocks = useMemo(() => parseReport(run.report), [run.report]);
  const sources = useMemo(() => sourcesOf(run), [run]);
  const sourceByNumber = new Map(sources.map((source) => [source.number, source]));
  const inline = (content: Inline[]) => renderInline(content, sourceByNumber, ids);

  return (
    <>
      <ReportRegion run={run}>{blocks.map((block, index) => renderBlock(block, index, inline))}</ReportRegion>
      <SourcesList sources={sources} cited={citedSources(blocks)} ids={ids} />
    </>
  );
}

// The region's language is the Report's (ADR 0004); its heading is part of the
// panel, so it stays in the UI's language.
function ReportRegion({ run, children }: { run: ReportRun; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} aria-busy={run.status === 'writing'} lang={run.language}>
      <h2 id={headingId} lang="en">
        Report
      </h2>
      {children}
    </section>
  );
}

function renderBlock(block: Block, key: number, inline: (content: Inline[]) => ReactNode) {
  switch (block.type) {
    case 'heading': {
      const Heading = `h${block.level}` as const;
      return <Heading key={key}>{inline(block.content)}</Heading>;
    }
    case 'paragraph':
      return <p key={key}>{inline(block.content)}</p>;
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';
      return (
        <List key={key}>
          {block.items.map((item, index) => (
            <li key={index}>{inline(item)}</li>
          ))}
        </List>
      );
    }
  }
}

function renderInline(content: Inline[], sources: Map<number, Source>, ids: LinkIds) {
  return content.map((part, index) => {
    if (part.type === 'text') return part.text;
    const source = sources.get(part.number);
    // A marker with no matching Source can't link anywhere, so it stays text.
    if (!source) return `[${part.number}]`;
    return (
      <Citation
        key={index}
        source={source}
        id={part.first ? ids.citation(source.number) : undefined}
        href={`#${ids.source(source.number)}`}
      />
    );
  });
}

// An in-page link to its Source, with a preview of the Source's title and
// domain on hover and focus. The preview can be hovered and is dismissed with
// Esc (WCAG 1.4.13).
function Citation({ source, id, href }: { source: Source; id: string | undefined; href: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <span
      className="citation"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <a
        id={id}
        href={href}
        aria-label={`Source ${source.number}: ${source.title}`}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        [{source.number}]
      </a>
      {open && (
        <span role="tooltip" className="citation-preview">
          <span className="citation-preview-title">{source.title}</span>
          <span className="citation-preview-domain">{domainOf(source.url)}</span>
        </span>
      )}
    </span>
  );
}

function SourcesList({ sources, cited, ids }: { sources: Source[]; cited: Set<number>; ids: LinkIds }) {
  const headingId = useId();
  if (sources.length === 0) return null;
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>Sources</h2>
      <ol>
        {sources.map((source) => (
          <li key={source.number} id={ids.source(source.number)} value={source.number}>
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${source.title} (opens in new tab)`}
            >
              {source.title} <span aria-hidden="true">↗</span>
            </a>{' '}
            <span className="source-domain">{domainOf(source.url)}</span>
            {cited.has(source.number) && (
              <>
                {' '}
                <a
                  href={`#${ids.citation(source.number)}`}
                  aria-label={`Back to citation for Source ${source.number}`}
                >
                  Back to citation
                </a>
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

// Shown when the Report can't be rendered, so the user still gets the text.
function PlainReport({ run }: { run: ReportRun }) {
  const [copied, setCopied] = useState<'yes' | 'failed' | undefined>();
  const copy = () => {
    navigator.clipboard.writeText(run.report).then(
      () => setCopied('yes'),
      () => setCopied('failed'),
    );
  };

  return (
    <ReportRegion run={run}>
      <p lang="en">The Report could not be formatted, so here is its plain text.</p>
      <p style={{ whiteSpace: 'pre-wrap' }}>{run.report}</p>
      <button type="button" lang="en" onClick={copy}>
        Copy
      </button>
      <span role="status" lang="en">
        {copied === 'yes' && 'Copied'}
        {copied === 'failed' && 'Could not copy. Select the text and copy it instead.'}
      </span>
    </ReportRegion>
  );
}
