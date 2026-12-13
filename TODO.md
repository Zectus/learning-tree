# Remaining Work & Handoff Notes

## 1. Current Backlog
- Completed tutorial overhaul (`js/core/tutorial.js`): boiled down from 25 slides to 7 high-signal interactive steps (map → lesson prompt → quiz & notes → mark known → Explore trees & study tracks → New tree → My Trees & sync).
- Completed audit hardening items from `opus-5.5-review.md`:
  - Stable `treeId` UUID + node slug progress identity with backward-compatible legacy migration (`io.js`, `progress.js`, `library.js`, `catalog/index.json`).
  - Strict `<meta http-equiv="Content-Security-Policy">` with zero inline scripts/handlers in `index.html`, verified live against KaTeX, JSXGraph 2D, Plotly 3D, Firebase Auth, and Firebase RTDB.
  - Tightened `js/learn/node-prompt.js` (~51 KB → ~22 KB) while preserving all format, graph, callout, and review rules.
  - IndexedDB guest local library (`learning-tree-local`) with automatic `localStorage` migration, synchronous `pagehide` staging buffer, cross-tab `BroadcastChannel`/`storage` sync, and `localStorage` fallback.
  - Live Firebase RTDB Emulator rules tests (`npm run test:rules`, `test/emulator/database-rules.test.js`) wired into GitHub Actions CI (`.github/workflows/test.yml`).

## Companion Tools
- **Math Video Toolkit (`math-video-toolkit`):** Previously archived on local branches in this repo, now extracted into its own standalone repository (`../math-video-toolkit`) to keep `learning-tree` purely a static web app. It renders KaTeX-typeset narrated math videos, animated 2D graphs, and pause-to-solve questions from JSON projects (and can pair with lessons from `catalog/`).

## Established UI & Design Conventions
- **Palette:** Neutral, theme-native styling in both light and dark modes (`--invert-bg`/`--invert-text` for primary actions; avoid loud solid blue button fills).
- **Responsive scaling:** `js/core/scale.js` scales `html { font-size }` via `UI_SCALE` (up to `1.8×` on wide monitors). Any JS-computed layout dimensions must use `rem` or multiply by `window.UI_SCALE`.
- **AI prompt delivery:** Keep single-lesson (`.txt`) and tree-design (`.json`) prompts instructing downloadable file-only delivery so raw output stays hidden in AI chats while supporting 1-click copy from the AI file viewer or file download/upload.
