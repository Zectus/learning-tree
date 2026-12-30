# learning-tree

A prerequisite-tree learning app. You build (or generate) a tree of topics where each node unlocks once its prerequisites are done; each node becomes a generated lesson with quiz questions; progress, notes and saved trees can sync to an account.

Static site that runs straight from the source files. Deploys bundle it into two files first (`npm run build`). Firebase (auth + realtime database) is used only for optional account sync.

## Running it

Serve the folder over http — opening `index.html` straight from disk (`file://`) won't work fully, because browsers refuse to load the ES-module `js/persistence/cloud.js` from `file://`, so sign-in and sync are dead. Everything else still works offline.

```sh
python3 -m http.server 8000     # or any static server
# then open http://localhost:8000
```

## How it's used

1. **Explore** opens on the ready-made trees (16 so far, in English and Spanish except one). Pick one and start studying; every lesson is already written.
2. **Tree → New tree** gives you a prompt to paste into an AI chat, from a topic or an attached file. Bring back the `.json` it produces.
3. **Click an available topic.** If it has no lesson yet, copy the prompt into an AI chat, then paste or upload the `.txt` it writes. Structural errors are flagged with a one-click fix prompt.
4. **Drop a file anywhere** on the page and it goes where it belongs: a study track joins your tracks, a tree fills its place by `collectionId`, and a lesson `.txt` goes to the topic it is named after.
5. **My Trees** keeps whole trees with their lessons, in this browser or in your account when signed in.

Explore covers 149 mathematics subjects from elementary to graduate level. Subjects without a ready-made tree give you a prompt that builds one within that subject's scope. Recommended preparation is a suggestion and never locks anything. Any subject can be linked with `#explore=<subject-id>`.

## Lessons

Lesson files mark each question's correct option with `[ANSWER: X]` and explain it in an optional `[WHY]…[/WHY]` block, shown once the question is answered. The app shuffles options on screen, so explanations name options by content, never by letter. Files are checked on import (`js/learn/lesson-validator.js`).

Answering the last question marks the topic complete and offers the next topic and another go at the missed questions.

The legacy multi-lesson / JSONL checkpoint batch generator has been moved out of the web app into `tools/batch-generation/` as an external reference resource.

## Interface language

On your first visit, the interface uses your browser's preferred supported language
(English or Spanish), falling back to English. A saved language choice takes priority.
Choose **Account → Español / English** to switch the entire interface without
reloading. The choice is remembered in this browser. Menus, dialogs, tooltips,
errors, lesson controls, and drawing tools are available in both
languages. Generation instructions always use the shared English templates; the
requested output language controls the generated tree or lesson content. Blank
generation-language fields default to the interface language; an explicit language or one stored in a tree is preserved.

Imported lesson text, tree names, node labels and explanations, account identities,
notes, drawings, and editable field values stay as written. Switching the interface
does not regenerate lessons or reset answers, progress, or the current tree.

## Saving

- **Trees** are saved when you leave the page or open another tree, and only if you changed something. `state.savedTree` records which stored version the canvas matches.
- **Progress** is saved field by field ("this topic, this question"), so two devices or tabs never overwrite each other's work.
- If a tree was edited in two places, both versions are kept in My Trees.
- Signed in, anything not yet confirmed by the server waits in the browser and is sent on the next visit.
- Signing in brings along trees and progress made as a guest.

`test/saving.test.js` holds the rules that must never break: leave, come back, or open a second device, and nothing is lost or rolled back.

## Layout

```
app-sign-in.html      Google sign-in page opened by the Android app (runs in the phone's browser)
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
scripts/              production bundle
tools/                reference material that is not part of the app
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

`js/persistence/cloud.js` contains the project's client config. That config is not a secret; what protects the data is the database's security rules in [`database.rules.json`](database.rules.json) (configured in `firebase.json`). They restrict `users/$uid` to `auth.uid === $uid`, validate entry shapes, and let a username be claimed only while it is free and released only by its owner, without exposing the full list of names.

Rules are not deployed with the site. After changing them, run `npx firebase-tools@15 deploy --only database`.

### Graphs in answer explanations

A `[GRAPH]` block can also go inside a question's or bonus question's `[WHY]`. It is drawn
when the explanation appears, after the reader answers.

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
