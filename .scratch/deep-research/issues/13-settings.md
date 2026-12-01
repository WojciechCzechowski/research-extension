# 13: Settings: own key, model, limits, Excluded domains

**What to build:** The user can switch to own-key mode by pasting an Anthropic API key, kept only until the browser closes unless "Remember key on this device" is ticked. They can pick the model, set the step, page and time limits, and edit the list of Excluded domains.

**Blocked by:** 06 (Write report now, Cancel, limits)

**Status:** ready-for-agent

- [ ] Mode switch between Mock mode (default) and own-key mode
- [ ] The API key is stored in `chrome.storage.session` by default and in `chrome.storage.local` only when "Remember key on this device" is ticked; never `chrome.storage.sync`
- [ ] Model picker: Opus 5.5 (default), Sonnet 5.5, Haiku 5.5, with a note that the cheaper models save money
- [ ] Step, page and time limits are editable and used by the engine
- [ ] Excluded domains list is editable, with defaults (mail, banking, the user's Google account)
- [ ] Form errors are linked with `aria-invalid` and `aria-describedby`; all controls work by keyboard
- [ ] Seam 2 tests for each setting and the key-storage rule; axe passes
