import type { Run } from '../shared/run';

// The Discovered URL check (ADR 0003). The Agent may open only a URL that one
// of this Run's searches returned: an allow list built during the Run and
// enforced here, not by the prompt. A hostile page can't send the Agent to a
// domain the attacker controls, and links found inside pages are never followed.
export function isDiscoveredUrl(run: Run, url: string): boolean {
  const wanted = comparable(url);
  if (wanted === undefined) return false;
  return run.steps.some(
    (step) =>
      step.status === 'done' &&
      step.result.type === 'search' &&
      step.result.results.some((result) => comparable(result.url) === wanted),
  );
}

// The URL as compared: without its fragment and with the host lowercased (both
// done by the URL parser). Everything else must match exactly, the query string
// most of all, since that is where leaked data would travel. Credentials are
// kept for the same reason. Undefined for a string that isn't a URL.
function comparable(url: string): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  parsed.hash = '';
  return parsed.href;
}
