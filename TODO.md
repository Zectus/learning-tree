# Remaining Work & Handoff Notes

## 1. Current Backlog
Details and status of the latest audit: `opus-5.6-review.md`.

- **Explanations for answers.** Lessons support `[WHY]…[/WHY]` in each question. *Elementary Vectors* has them (EN + ES) as the sample; once its style is approved, write them for the other trees.
- **PUCP determinants tree** goes well past the syllabus (general fields, Cayley–Hamilton, Jordan chains). Proposal: mark those topics optional.
- **Banach Spaces** has 2 of 20 lessons: finish or hide.
- **Logic and induction trees** have almost no visuals.
- **Owner only:** GitHub Pages source → GitHub Actions; deploy `database.rules.json`.

## Companion Tools
- **Math Video Toolkit (`math-video-toolkit`):** Previously archived on local branches in this repo, now extracted into its own standalone repository (`../math-video-toolkit`) to keep `learning-tree` purely a static web app. It renders KaTeX-typeset narrated math videos, animated 2D graphs, and pause-to-solve questions from JSON projects (and can pair with lessons from `catalog/`).

## Established UI & Design Conventions
- **Palette:** Neutral, theme-native styling in both light and dark modes (`--invert-bg`/`--invert-text` for primary actions; avoid loud solid blue button fills).
- **Responsive scaling:** `js/core/scale.js` scales `html { font-size }` via `UI_SCALE` (up to `1.8×` on wide monitors). Any JS-computed layout dimensions must use `rem` or multiply by `window.UI_SCALE`.
- **AI prompt delivery:** Keep single-lesson (`.txt`) and tree-design (`.json`) prompts instructing downloadable file-only delivery so raw output stays hidden in AI chats while supporting 1-click copy from the AI file viewer or file download/upload.
- **Lesson voice:** calm and plain. No ALL-CAPS words, no exclamation marks, no filler enthusiasm. Reason first, result second. Every question should explain its answer.
- **Actions inside lessons:** outlined rows like the answer options, and plain text links for secondary actions. No filled button pairs.
- **Less on screen:** prefer removing or merging over adding. No emojis, no browser-default dialogs, no badges that repeat what is already visible.
- **Saving:** only save a tree the user changed. Go through `state.savedTree` / `markTreeSaved()` and add a case to `test/saving.test.js` for any new way to open, leave or restore a tree. Lesson files edited in `catalog/` need a higher `v` in `catalog/index.json`, or returning visitors keep the old text.
- **Closing a finding** needs a test that fails without the fix.
