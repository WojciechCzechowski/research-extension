# 18: Full-report page with PDF and Markdown

**What to build:** From the panel the user opens the Report full-width in a tab, saves it as PDF through the browser's print dialog, or downloads it as Markdown.

**Blocked by:** 05 (Streaming Report)

**Status:** done (manual check pending)

- [x] A full-report page entry (added to the build) reads the Run by id and renders the Report with the same renderer as the panel
- [x] "Save as PDF" opens the print dialog; a print stylesheet produces a clean document with Citations and Sources; no PDF library
- [x] "Download Markdown" saves the Report with Citations and a Sources list
- [x] Headings, `lang` and Citation names match the panel's accessibility rules
- [x] Seam 2 tests for the page and the Markdown output
- [ ] Manual check: the saved PDF passes a PDF accessibility checker
