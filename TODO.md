# Remaining Work & Handoff Notes

## 1. Optional / Future Polish
- Consider whether `js/learn/node-prompt.js` (~46.5 KB) can be tightened without degrading lesson or graph quality.
- Deferred from `opus-5.5-review.md` (require live browser / schema migration testing):
  - Add a `<meta http-equiv="Content-Security-Policy">` after verifying Google Sign-In popup, Firebase RTDB WebSocket/long-poll, Plotly 3D, JSXGraph, and KaTeX in a live browser (CDN SRI + pinned JSXGraph are already in place).
  - Evaluate IndexedDB for the guest local library (weighing `pagehide` synchronous autosave reliability and cross-tab `storage` events).
  - Migrate progress identity from root-label signature + node labels to stable `treeId` UUIDs and node slugs with backward-compatible migration for existing Firebase/localStorage records and `catalog/index.json`.
  - Add Firebase RTDB emulator rules tests if Firebase CLI/emulator tooling is added to CI (rules are now versioned in `database.rules.json` and structurally verified by `test/audit-fixes.test.js`).

## Companion Tools
- **Math Video Toolkit (`math-video-toolkit`):** Previously archived on local branches in this repo, now extracted into its own standalone repository (`../math-video-toolkit`) to keep `learning-tree` purely a static web app. It renders KaTeX-typeset narrated math videos, animated 2D graphs, and pause-to-solve questions from JSON projects (and can pair with lessons from `catalog/`).

## Established UI & Design Conventions
- **Palette:** Neutral, theme-native styling in both light and dark modes (`--invert-bg`/`--invert-text` for primary actions; avoid loud solid blue button fills).
- **Responsive scaling:** `js/core/scale.js` scales `html { font-size }` via `UI_SCALE` (up to `1.8×` on wide monitors). Any JS-computed layout dimensions must use `rem` or multiply by `window.UI_SCALE`.
- **AI prompt delivery:** Keep single-lesson (`.txt`) and tree-design (`.json`) prompts instructing downloadable file-only delivery so raw output stays hidden in AI chats while supporting 1-click copy from the AI file viewer or file download/upload.
