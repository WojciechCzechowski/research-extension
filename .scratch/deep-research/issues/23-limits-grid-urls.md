# 23: Limits grid and URL wrapping

**What to build:** Two layout fixes left from ticket 22. The three limit fields in Settings line up in one row at side-panel width, and fall back to one column when the panel is too narrow (for example at 200% zoom). A Step's URL, shown until the page's title is known, wraps at path boundaries instead of in the middle of a word.

**Blocked by:** 22 (UI polish)

**Status:** done

- [x] At ~360px the three limit fields sit in one row with their labels, inputs and hints aligned; below ~17rem of space they stack
- [x] A Step's URL wraps after `/`, `?`, `&`, `#` and `=`; its text, and so what screen readers read, is unchanged
