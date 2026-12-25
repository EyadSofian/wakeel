# ADR-142: Text keeps a readable line

**Status:** accepted. Eyad asked for it on 2026-12-25, on a picture of three pages at phone width: words stacked one under another look unprofessional in English and Arabic; lay the text out properly, and be clear about what is bold and what is light.
**Changes:** ADR-101 (when the column folds, how a page header wraps), ADR-141 §3, design system §2.2 and §5.17; removes 48 unused tokens.

## Context

Every page was measured at eight widths, 360 to 1440 px, in both languages. 57 texts were stacked or cut. Most were not on a phone but in a window of 768 to 1100 px, where the open column took a third of the width: the inbox's four numbers had 18 px for their captions, plans broke every two words, and an agent's name in the top bar showed one letter. In rows, the name and its facts had the same weight and colour.

## Options

1. **Fix each page.** The next page has the same fault.
2. **Cut long text with an ellipsis.** Tidy, but it hides what people came to read.
3. **Shared rules for width and for weight, and a test that measures them.** Chosen.

## Decision

1. **Under 1100 px the column folds to icons on its own.** A person can still open it.
2. **A box moves to the next line before its words stack.** Cards have a least width they can be read at; a header's actions go under its title; a title wraps and is never cut. Four number cards are four in a row or two by two, never three and one.
3. **Three weights, one job each.** 600: a title, a number that is the point of its card, the selected item. 500: the name that leads a row, a label, a button. 400 in the secondary colour: every fact and explanation.
4. **A cut name keeps its own direction and starts where the line above it starts**, so an Arabic name in an English page does not float at the far side.
5. **A cell never wraps its chips and buttons.** The table scrolls inside its box.
6. **The contact's details take a column of their own from 1440 px**, not 1280: with four columns the conversation had 180 px and its customer's name showed one letter. Below that the same button opens them over the page.
7. `tests/text-layout.spec.ts` fails when a text takes three lines or more of under 12 letters each, or a page title is cut, on 23 pages at six widths in both languages.

## Consequences

- The Back Office shares the header, table and number cards and changes with them.
- 48 colour, size and motion tokens that nothing in the repository used are gone, which keeps the CSS inside ADR-102's 50 KB.
- Tables with many controls (pipelines, secrets) scroll sideways in a narrow window.
