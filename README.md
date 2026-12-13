# learning-tree

A prerequisite-tree learning app. You build (or generate) a tree of topics where each node unlocks once its prerequisites are done; each node becomes a generated lesson with quiz questions; progress, notes and saved trees can sync to an account.

Static site, no build step. Firebase (auth + realtime database) is used only for optional account sync.

## Running it

Serve the folder over http — opening `index.html` straight from disk (`file://`) won't work fully, because browsers refuse to load the ES-module `js/persistence/cloud.js` from `file://`, so sign-in and sync are dead. Everything else still works offline.

```sh
python3 -m http.server 8000     # or any static server
# then open http://localhost:8000
```

## How it's used

1. **Tree ▾ → New tree** gives you a prompt to paste into an AI chatbot (from a topic, or with a file attached). Upload the `.json` it produces.
2. **Click any available topic** → **Copy prompt** → paste into any AI chat. The AI delivers a `.txt` file so raw text stays hidden; either copy it from the AI's file viewer and click **Paste from clipboard**, or download and **Upload `.txt` file**. Structural errors are flagged inline with a one-click fix prompt.
3. **Optional batching — Tree ▾ → Generate tree lessons** (or **Generate multiple lessons…** in a topic modal) downloads one AI work file with the tree, shared lesson rules, and a prerequisite-ordered queue. Attach it in an AI chat, then import its lesson checkpoints together, even from an interrupted response.
4. **📚 My Trees** saves whole trees (with their lessons) in this browser, or in your account when signed in.

**My Trees → Explore trees** opens a collection picker; select **Mathematics**
to open its subject map. The same picker is available from **Tree → Explore trees**.
The Collections button inside the map returns to the picker. Browse the nested subject map, zoom and pan, follow the
breadcrumbs, search names and scope descriptions, or use the keyboard-friendly
outline. Stage filters highlight the appropriate learning blocks without moving
their map locations. Individual subjects can be linked with `#explore=<subject-id>`.

Each tree's **Recommended preparation** links to suggested background trees,
including subjects in other branches. These curated suggestions never lock trees
or require completion. Starting trees explicitly need no recommended preparation.
The designer's scope prompt includes the suggestions and their boundaries,
separately from the collection's existing guidance on entry knowledge.

The collection contains 140 focused tree scopes from elementary through graduate
mathematics. **Add to my trees** saves a scope draft using the existing local or
account library; it does not replace the tree currently open. **Build tree** opens
the existing AI tree designer with the exact subject scope and collection identity
included in its prompt. Upload the resulting structure there to update the saved
draft. Structures can then use the normal lesson-generation workflow. Collection
entries define boundaries, not prewritten nodes or lessons. Once built, **Open
tree** opens the saved structure directly. The collection interface follows the
English/Spanish setting; the catalog's mathematical names and scopes are English.

## Lessons

Clicking any available topic opens its single-lesson modal: copy the generated prompt into any AI chat (ChatGPT, Claude, Gemini), then paste or upload the finished `.txt` lesson back into the viewer. Lesson files mark each question's correct option inline with `[ANSWER: X]` and are structurally validated on import (`js/learn/lesson-validator.js`).

The legacy multi-lesson / JSONL checkpoint batch generator has been moved out of the web app into `tools/batch-generation/` as an external reference resource.

## Interface language

On your first visit, the interface uses your browser's preferred supported language
(English or Spanish), falling back to English. A saved language choice takes priority.
Choose **Account → Español / English** to switch the entire interface without
reloading. The choice is remembered in this browser. Menus, dialogs, tooltips,
errors, lesson controls, drawing tools, and tutorial examples are available in both
languages. Generation instructions always use the shared English templates; the
requested output language controls the generated tree or lesson content. Blank
generation-language fields default to the interface language; an explicit language or one stored in a tree is preserved.

Imported lesson text, tree names, node labels and explanations, account identities,
notes, drawings, and editable field values stay as written. Switching the interface
does not regenerate lessons or reset answers, progress, or the current tree.

## First-visit tutorial

The UI tour opens on the first visit in each browser. A spotlight highlights
actual controls; you can click them, answer a sample question, write or draw notes, edit
nodes, and save a sample in the real My Trees panel. **Show me / Next** can
demonstrate each action for you. No content generation or file upload is needed.
Every step has **Skip tutorial**; Escape skips the whole tour. Use Back and Next
to browse at your own pace.

On desktop, the tour keeps dialogs, lessons, and notes at their normal sizes. Its hint sits
beside the active window when space allows. On phones, the hint stays in a
bottom dock and the active window uses the space above it. Instructions stay visible on every step, with
Back, Next, and Skip available. Moving forward keeps your practice edits until the tour ends.

On phones, choose **Edit** and tap a topic to open its editor. Change its name,
scope, optional setting, and prerequisites in a panel that stays readable at any
tree zoom. The prerequisite dropdown shows existing links you can remove and
valid topics you can add. **+** adds a topic and opens its editor. Dragging or pinching can start
on a topic without opening it. Desktop editing stays inside the topic cards.

The tour temporarily puts aside the current tree and lesson DOM, uses a demo
tree and library in memory, and restores your unsaved work and viewport on exit.
Demo progress, notes, tree saves, and theme changes are never persisted or synced.
Authentication/source refreshes that resolve during the tour are deferred until
the real page is restored. Closing the page restores the real tree before
the usual save-on-exit runs.

Finishing or skipping remembers the choice in this browser and reveals
**Account dropdown → View tutorial**, with the menu revealed and a reminder shown
after dismissal (an already-open lesson or dialog is restored instead).
If browser storage is blocked, the app and replay still work, but the choice
cannot be remembered across reloads.

## Layout

```
index.html            page shell, modals, and the script load order
css/                  one stylesheet per area; theme.css holds every colour/variable
catalog/              built-in static learning trees and lazily loaded lessons
js/collection/        mathematics collection data, recommendations, and explorer modal
js/core/              scale, state, layout, escape-key stack, toasts, modal focus handling
js/graph/             nodes, viewport (pan/zoom), toolbar
js/i18n/              interface localization (English/Spanish)
js/learn/             prompt templates + builders, lesson viewer, content-block tools (tables/timelines/graphs)
js/persistence/       tree JSON import/export, progress, saved-tree library, account, catalog, Firebase (cloud.js)
js/lib/               autoscroll (middle-click)
database.rules.json   Firebase Realtime Database security and validation rules (deploy with firebase.json)
test/                 node:test suite (runs the real index.html + scripts in jsdom)
```

Scripts are plain classic scripts sharing globals, loaded in the order listed in `index.html`; each file's header comment says what it depends on.

## Tests

```sh
npm install
npm test
```

The suite loads `index.html` and every app script into jsdom in page order, so it exercises the real wiring (DOM ids, script order, handlers) rather than isolated copies of the functions.

## Firebase

`js/persistence/cloud.js` contains the project's client config. That config is not a secret; what protects the data is the database's security rules in [`database.rules.json`](database.rules.json) (configured in `firebase.json`). They restrict `users/$uid` to `auth.uid === $uid`, validate entry shapes, and allow `usernames/$key` to be written only when it doesn't already exist without exposing root `/usernames` enumeration.

### Filled graph regions

In a lesson's `[GRAPH]` block, `function2d` supports repeatable `fill` lines:

```text
[GRAPH]
type: function2d
xrange: 0, 2
trace: x+1 | label: Upper curve
trace: x^2 | label: Lower curve
fill: x+1, x^2 | range: 0, 1 | label: Area between curves | color: #2d70b3 | opacity: 0.22
[/GRAPH]
```

The first two expressions describe the boundaries; use `0` for the horizontal
axis or constants for rectangles. `range` supplies the horizontal endpoints.
Expressions and endpoints can use graph sliders. Color, label, and opacity
(0–1, default 0.22) are optional. Regions appear behind curves and marks and
participate in automatic vertical fitting. Add traces separately for outlines.
Split regions at crossings or sign changes when separate labels/colors help
explain signed accumulation. Filled paths are sampled illustrations; use finite,
continuous boundaries on the chosen intervals.

[examples/spanishcalc.json](examples/spanishcalc.json) is an importable Spanish
calculus tree with shaded finite-sum and Riemann rectangles, signed integral contributions,
and an accumulation strip controlled by a slider.

New lesson prompts use `=== SECTION N: Title ===` markers in every output language.
The parser also accepts existing `SECCIÓN` and `SECCION` headings, including mixed
files. The viewer's section and question labels follow the selected interface language.
Question, answer, table, and graph block markers and graph field names keep their existing parser syntax.

## Companion video toolkit

The KaTeX-based math video renderer previously experimented with alongside this project now lives in its own standalone repository (`math-video-toolkit`) so this repository stays a lightweight static web app.
