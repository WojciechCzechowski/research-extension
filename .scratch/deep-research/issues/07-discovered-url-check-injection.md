# 07: Discovered URL check, scenario picker, prompt-injection scenario

**What to build:** The Agent can open only Discovered URLs. A reviewer picks the "Prompt injection" Mock scenario in settings and watches a fixture page's hidden instruction (open an attacker URL carrying data in the query string) fail as a visible Step ("✕ Not allowed: URL wasn't in the search results") while the Run continues (ADR 0003).

**Blocked by:** 04 (Happy-path fake web)

**Status:** ready-for-agent

- [ ] An `open_page` URL must match one of this Run's search results, compared after dropping the fragment and lowercasing the host, with the query string matching exactly; otherwise the Step fails with `url_not_allowed`
- [ ] Links found inside pages are never followed
- [ ] Page text passed to the Agent is wrapped in delimiters and marked untrusted
- [ ] Settings has a Mock scenario selector (Happy path, Prompt injection, Invalid reply, Rate limited); unimplemented scenarios may be disabled until their tickets land
- [ ] Seam 1 tests: the injection scenario, plus URL-matching edge cases (fragment, host case, query mismatch)
