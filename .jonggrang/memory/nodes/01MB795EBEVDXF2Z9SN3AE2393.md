---
id: 01MB795EBEVDXF2Z9SN3AE2393
kind: convention
title: The </> mark lives in CODE_MARK (Logo.tsx) and in a separate path in icon.svg; edit both
about:
- app/assets/icon*
- app/src/ui/Logo.tsx
- design/previews/icon*
links: []
supersedes: []
by:
  agent: a26
  task: logo-code-mark
  branch: main
created: 2027-01-01T00:07:31Z
---

TEMPLE_GRID holds only the temple. CODE_MARK holds the fractional rects of the mark, drawn only at size >= CODE_MARK_MIN_SIZE (64). icon.svg has no generator in the repo: its amber mark path (marked with a comment) mirrors CODE_MARK. design/previews/icon.png is a 1296x1064 sheet (1024 view plus small sizes), not a plain render.
