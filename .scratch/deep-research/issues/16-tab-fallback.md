# 16: Tab fallback in a collapsed "Research" tab group

**What to build:** When a page needs a real browser to render, the Run opens it in an inactive tab inside one collapsed "Research" tab group, extracts from the live DOM, and removes the group when the Run ends. The user can see the agent is working without it cluttering their tabs. Never used for Excluded domains (ADR 0002). *First item to cut if time runs short.*

**Blocked by:** 13 (Settings), 15 (Real Web)

**Status:** done

- [x] Triggered when fetched-and-extracted text is shorter than about 500 characters
- [x] Page opens in an inactive tab inside one collapsed "Research" tab group; the user's own tabs are untouched
- [x] Text is extracted via a single injected script (no content script); ~15s timeout
- [x] Never used for Excluded domains
- [x] The group is removed when the Run ends, whatever the final status
- [ ] Manual (left for the user) check with a page that needs JavaScript to render
