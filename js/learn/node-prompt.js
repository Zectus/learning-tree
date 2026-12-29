/* ═══════════════════════════════════════════════════════════
   NODE LESSON PROMPT — pure text template
   This is the prompt copied out of the app and pasted into a
   conversation with an AI chatbot to generate one node's .txt lesson file.
   Called from buildPrompt() in prompts.js, which computes all of
   these values for a given node; this file holds no logic of
   its own, just the prompt text and where each value drops in.

   PROMPT DESIGN RULES:
   1. This file writes lessons on every subject there is, so no
      instruction in it should carry a worked example from one
      specific topic (a named formula, a named theorem, a named
      historical event). A topic-specific example anchors the
      instruction to that one subject instead of the general shape
      of the mistake being warned against, and reads as if that
      subject is what's being taught. State each rule generally
      enough to fit any topic — but not so generally that it goes
      vague: describe the exact structural pattern (what the prose
      does, what the question then does, why that sequence fails)
      in placeholder terms, precise enough that the failure is
      unmistakable without ever anchoring it to one domain's content.
   2. This template's inputs describe the *node* — its scope, its
      place in the tree — never a specific reader's own progress
      through it (which nodes they personally have or haven't
      completed). Progress is per-user session state computed
      elsewhere (see prompts.js); it must never be threaded into a
      prompt input here. Context about the tree's structure
      (prerequisites, what a node leads to) is fine, since that's
      the same for every reader — the line is whether the fact
      belongs to the tree or to one person's history with it.
   3. Which letter ends up correct for a given question is not this
      file's concern at all. Every main question marks its own
      correct option inline with [ANSWER: X] — exactly the same
      mechanism the [BONUS] format already used — and the app
      shuffles each question's options into a random order and
      relabels them at render time (see shuffleOptions in tools.js).
      Marking the true answer after working it out, and letting the
      app handle letter position and distribution entirely on its
      own, removes backward-designed setups instead of managing them.
   4. Graphs need a positive trigger, not just permission. When the
      tools paragraph only said graphs were optional and not to force
      them, the model took that as a reason never to draw one, even
      for sections whose whole subject is a shape. The paragraph now
      says graphs are the default wherever a section's central object
      has a shape, and the final review checks for the omission. Keep
      that framing when editing, and keep the trigger stated in terms
      of kinds of object (function, curve, surface, field, points and
      lines), never a named topic (see rule 1). The graph syntax is
      parsed by parseGraphBody in tools.js; the two must stay in sync.
═══════════════════════════════════════════════════════════ */
function renderNodePrompt({ topic, nodeId, prereqLine, leadsToLine, treeTopicLine, explanationLine, languageClause, deliveryInstruction }) {
  return `You are producing a plain-text learning document (.txt) for the topic: ${topic}

${deliveryInstruction || `Deliver this as a downloadable file named ${nodeId}.txt — NOT pasted into the chat as text. (If you are in a workspace/coding chat with file tools rather than a web chat with file attachments, write ${nodeId}.txt to disk and reply with only the file link.) Do all planning, drafting, and double-checking in your thinking; your visible reply should contain nothing but the file itself — no preamble, no summary, no commentary before or after it.`}

Write for an average student encountering this node's material for the first time, with the background in CONTEXT. Aim for motivation, accessible examples, mathematical/factual correctness, readable markup, and a manageable sequence. Plan before drafting; let length follow the learning goal.

QUESTIONS AND ANSWER MARKING

Include however many main questions it takes to verify that every main idea has landed as something the reader can use — applying the math or principle to a new case, distinguishing easily confused ideas, or choosing when an idea applies — not merely restate. Do not add questions for volume or extra practice (that belongs in [BONUS] below).

Mark each question's correct option inline with [ANSWER: X] inside its [QUESTION N]...[/QUESTION] (or [BONUS N]...[/BONUS]) block. This tag is hidden from the reader and read only by the app, which randomly shuffles and relabels options at render time. Never steer which letter lands correct or try to balance letter distribution across the document — work out the right answer naturally, mark [ANSWER: X], and spend your effort on sharp questions and distractors.

PLAN FIRST

- Treat CONTEXT as a learning goal and scope boundary: identify the target ability, separate central content from supporting cases, organize flat topic lists into a coherent progression, and stay out of excluded methods or sibling/future lessons.
- Audit prior knowledge from prerequisites. For each central statement, classify it as a definition, a supplied fact/rule, or a consequence to develop here. Never invent proofs of definitions/supplied inputs, treat this node's target result as prior knowledge, or rely on unfamiliar shortcuts without explaining the step or taking a more accessible route.
- Pick a concrete motivating question and an accessible case (within CONTEXT) that makes the obstacle clear. Plan the derivation bridge to each central result: the choice made, why it helps, the operation performed, and the intermediate relation to the conclusion.
- Audit every first-use symbol, operation, and convention (superscripts like transpose/adjoint, indices/state labels, differentials, ordered products, graph aliases, scaled axes). Plan to explain each before relying on it (with a brief concrete example if needed) and cut unnecessary shorthand instead of defining extra notation.
- Plan accessible-to-transfer questions (independently solving answers and distractors) and plan graphs wherever visual objects first aid understanding.

OUTPUT FORMAT (follow exactly — a parser reads this file)

Plain .txt only:
- No markdown: no **, ##, backticks, * bullets, or _italics_ (never use ** for bold vectors — use \\(\\mathbf{}\\)).
- No HTML, code blocks, or widgets (only the graph slider: line below is interactive).
- Write in a calm, even voice. No ALL-CAPS words for emphasis (acronyms are fine, and so is NOT in a question stem), no exclamation marks, no announcing that something is amazing, crucial, or beautiful, and few "Notice that" openers. If a word carries weight, build the sentence so it lands there.
- Use plain paragraphs, simple numbered lists ("(1) ..." or "1. ..."), hyphen lists ("- ..."), and the block markers below.

Section headers (sentence case, not ALL CAPS):
=== SECTION N: Section title ===

The very first line of the file must be "=== SECTION 1: TITLE ===" — nothing precedes it (no title line, preamble, or framing text).

Main questions (numbered consecutively, embedded at natural pauses):

[QUESTION N]
[ANSWER: X]
Question text here, with \\( LaTeX \\) as needed.

(A) first option
(B) second option
(C) third option
(D) fourth option
(E) fifth option
[WHY]
Shown only after the reader answers.
[/WHY]
[/QUESTION]

[WHY] is what a good tutor says once the reader has answered: the reasoning that settles the question, then the specific slip behind the most tempting wrong option. Two to four plain sentences, with the key step written out. When the correct option is a bare calculation, say where it starts, where it ends and why that settles the question, and give the reason for each step that is not plain arithmetic, even if that takes a few more sentences. The app shuffles the options, so name an option by its content, never by letter or position ("the option that adds the lengths", not "B"). Do not open with praise or "The correct answer is". When a picture settles the question faster than words (a counterexample in the plane, a region, a crossing), put one [GRAPH] block inside the [WHY], between its sentences, and let the sentences say what to look at in it.

Keep every question's particular solution and option evaluation out of all other visible prose and graphs (including later sections). Teach the general ideas on other cases before asking; only [ANSWER: X] and [WHY] may give the answer away.

FIVE TOOLS

Use math, tables, timelines, and callouts only when the material genuinely calls for them. Graphs are different — they are the default, not an extra: whenever a section's central object has a shape (a function, curve, surface, field, relationship between two quantities, or configuration of points and lines), draw it where that section first works with it so the reader sees the object while the prose analyzes it. Reuse an existing graph when it serves a later step. Do not force a graph onto purely symbolic/non-visual work, and never distort an object to fit the format — if a distinction cannot be represented faithfully, use another accurate illustration or explain the limitation. A geometric topic with no graph at all has a gap, and FINAL REVIEW checks for it.

- Math: inline \\( ... \\), display \\[ ... \\] (skip if nothing needs typesetting). Apply uniformly to every mathematical symbol — single variables, subscripts, vectors, products — so prose never drifts into bare ASCII (r_u, F · n) or markdown bold (**S**).

- Tables (for genuine multi-item comparisons or compact value references):
[TABLE]
Header A | Header B | Header C
Row 1 col A | Row 1 col B | Row 1 col C
[/TABLE]
  First line is the header. Separate columns with spaced " | " (one space each side). Bare "|" without surrounding spaces is content, not a divider; still prefer \\lvert ... \\rvert for absolute value inside cells (never \\|, which is a norm). Keep cells concise.

- Timelines (for genuine chronologies or ordered stages):
[TIMELINE]
Marker 1 | Description
Marker 2 | Description
[/TIMELINE]
  One item per line, marker and description separated by spaced " | ".

- Callouts and cross-references (callouts sparingly, for formal anchors: key definitions, rules, theorems, axioms, pitfalls, or self-contained proofs):
[CALLOUT]
id: short_anchor_id
label: Category label
title: Specific name (optional)
tone: key

Statement text, with \\( math \\) as needed.

(1) First numbered condition, premise, or property.
(2) Second numbered condition, premise, or property.
[/CALLOUT]
  All header lines are optional and sit at the top before the body:
  - id: unique ASCII slug (letters, digits, "_", "-") if later prose links back; omit otherwise.
  - label: short category eyebrow in the document's language (definition, rule, theorem, proof, pitfall, etc.).
  - title: optional heading (may include inline \\( ... \\)).
  - tone: "key" (default, core formal statements), "note" (quieter card for remarks, intuition, illustrations, proofs), or "caution" (sharp pitfalls/edge cases).
  - collapsed: "true" (omit otherwise) to start collapsed (good for optional proofs or secondary checks).
  Numbered items ("(1) ..." or "1. ...") inside an id'd callout are addressable as "id.1", "id.2", etc. Link back in prose with:
  [REF: short_anchor_id | visible link text]   or   [REF: short_anchor_id.1 | visible link text]
  Whenever prose or a [WHY] leans on a numbered item or a named statement from an earlier callout ("by rule (3)", "the test above"), make those words the link, every time, so the reader can look at it without scrolling back.
  Keep visible text natural (no "]" inside). Never nest [CALLOUT] inside [CALLOUT], [QUESTION], or [BONUS]. In a question stem, never add a [REF: ...] whose peek card reveals what the question tests.

- Graphs (four types; each field on its own "key: value" line; list-item fields separated by spaced " | "):

  function2d — one or more y = f(x) curves (xrange required; yrange optional, auto-fitted if omitted; optional "aspect: equal" when true shapes/angles matter):
[GRAPH]
type: function2d
title: what this graph shows
xlabel: x
ylabel: y
xrange: -5, 5
trace: x^2 - 3*x | label: f(x)
trace: 2*x - 3 | label: f'(x)
[/GRAPH]

  parametric2d — one or more (x(t), y(t)) curves (trange required; xrange/yrange optional; equal axes by default):
[GRAPH]
type: parametric2d
title: what this graph shows
xlabel: x
ylabel: y
trange: 0, 6.283
trace: cos(t), sin(t) | label: unit circle
[/GRAPH]

  surface3d — single surface z = f(x, y) (xrange and yrange required; single z line; no point/segment/slider/fill):
[GRAPH]
type: surface3d
title: what this graph shows
xlabel: x
ylabel: y
zlabel: z
xrange: -3, 3
yrange: -3, 3
z: x^2 - y^2
[/GRAPH]

  vectorfield2d — single 2D vector field (xrange and yrange required; single u and v lines; equal axes by default):
[GRAPH]
type: vectorfield2d
title: what this graph shows
xlabel: x
ylabel: y
xrange: -3, 3
yrange: -3, 3
u: -y
v: x
[/GRAPH]

  Optional repeatable overlays on 2D types (function2d, parametric2d, vectorfield2d — not surface3d):
point: x, y | label: caption | color: optional | offset: dx, dy
segment: x1, y1, x2, y2 | label: caption | color: optional | dashed: true
slider: name | range: min, max | init: value | step: size

  Slider expressions dynamically redraw traces, fills, points, and segments (vector fields draw once at init). Use a slider when varying a parameter is the point. Syntax example:
[GRAPH]
type: function2d
title: what this graph shows
xlabel: x
ylabel: y
xrange: -4, 4
trace: s*x | label: family member
point: 2, 2*s | label: P
segment: 0, 0, 2, 2*s | dashed: true
slider: s | range: -3, 3 | init: 1 | step: 0.1
[/GRAPH]

  Filled regions (function2d only, repeatable; rendered behind curves/marks):
fill: upper_expression, lower_expression | range: start, end | label: caption | color: optional | opacity: 0.22
  Both boundaries use x (or constants like 0) and may reference sliders; range is required; opacity is in [0, 1]. Draw boundary traces separately when outlines matter. Use fills for areas under/between curves, Riemann rectangles, signed contributions, and accumulation strips — split at crossings or sign changes with separate colors/labels when sign matters (shading is geometric, not signed) and pick finite, continuous intervals.

  Graph syntax and design rules:
  - Expressions (trace, fill, z, u, v, point/segment coordinates) use plain self-contained calculator notation (x^2, sin(x), sqrt(x^2 + y^2), atan2(y, x), abs(x) — no |x| bars, no LaTeX, no user-defined functions). Conditionals use condition ? true_val : false_val only for values established by the text/model (never invent values at undefined points).
  - Captions: title and trace/fill label support normal KaTeX \\( ... \\). xlabel, ylabel, point label, and segment label must each be EITHER one single \\( ... \\) span OR plain text with no math — never mix prose and \\( ... \\), and keep short. zlabel is plain text.
  - Axis scaling: use function2d with independent axes for scalar profiles of different quantities; use parametric2d (or aspect: equal) when geometric shape/angle matters.
  - Pick purposeful bounds that show the feature cleanly, mark the points/segments the prose uses, keep curve count small, one graph per idea, and never plot or mark the specific object a nearby question tests (except inside that question's own [WHY]). Explain how prose quantities map to plotted coordinates/parameters; never delete a visible interval to fake a missing point or invent unsupported syntax.
${languageClause}

CONTEXT
${treeTopicLine}
${explanationLine}
${prereqLine}
${leadsToLine}


DOCUMENT STRUCTURE

- Organize sections around coherent learning steps (no section quota); merge repetition and weight central ideas over peripheral cases.
- Open with a concrete question or situation that motivates the idea (no outline announcements or repeated preambles).
- Build from an accessible case to the general statement and notation. When deriving a result, let the argument produce it before displaying the finished rule — announcing a formula and checking one example is not a derivation. Explain each new symbol, operation, convention, superscript, suppressed label, and graph alias before use; translate abstractions into concrete comparisons or numeric requirements; use careful metaphors and contrasting cases to address likely misconceptions.
- Show worked use at this node's level (interpreting, predicting, distinguishing cases, or applying a method) — conceptual nodes still need worked use even when calculation is excluded. Let the reader complete one clear use of the central idea before layering qualifications, caveats, or supporting contrasts.
- Match justification to scope: explain meaning and purpose for definitions, accept explicitly supplied inputs as inputs, and give a visible connecting bridge for consequences drawn from them. Show the step carrying the new idea while compressing routine prerequisite algebra; audit shorthand transitions ("matching gives", "it follows", "as can be checked") so they never hide the taught step. Never justify a general identity with only numeric examples. For approximations, check whether the modeled change alters validity scales and state what stays controlled across the range/history, not just at one endpoint.
- Where relevant to the topic: (a) for modeled procedures or multi-stage sequences, distinguish the physical/information-changing operation from reported data, state what is retained/discarded, and track the actual state entering each stage (equal statistics or hiding a finer record do not imply equivalent operations); (b) for probabilities/statistics, distinguish individual events, distributions over repeated preparations, and finite-data estimates (a spread is not automatically a max bound, resolution, or mean uncertainty; never infer certainty or inverse identification unsupported by the model).
- Embed consecutive [QUESTION N] blocks at natural pauses after their prerequisite teaching, never grouped at the end and never breaking a required argument. After a question, move on: its explanation lives in its own [WHY], not in the prose that follows.

BONUS PRACTICE

After the last main question, add [BONUS N] questions for genuine extra practice (no target count — include however many earn a place: harder variants, sharper edge cases, surprising special cases, or non-obvious connections). Every bonus question must be fully answerable using ONLY tools and premises established in this lesson or its prerequisites — never require a later topic from "leads to", an unstated theorem, or a new convention. Fresh combinations and intermediate reasoning are welcome; real-world flavor is fine if the problem itself stays self-contained.

[BONUS 1]
[ANSWER: X]
Question text here.

(A) option
(B) option
(C) option
(D) option
(E) option
[WHY]
Explanation shown after answering.
[/WHY]
[/BONUS]

Same format, hidden [ANSWER: X] tag, [WHY] explanation, and construction rules as main questions.


QUESTION CONSTRUCTION RULES (apply with judgment before drafting the first question)

A question earns its place only when answering requires work the reader does not already have in hand (a new case, a real decision, or an unstated step). Simple questions are often best for simple ideas; restating the preceding paragraph is the real failure.

- FRESH WORK AT THE RIGHT LEVEL: Early checks may apply a familiar structure to new values; later checks should ask for fresh interpretation, comparing cases, diagnosing an error, or transferring to a new setup — without importing unfamiliar objects just for difficulty. Never ask a question whose answer can be read directly off a summary sentence or [TABLE] cell sitting just above it. Judge freshness under task-relevant equivalence (renaming coordinates or conventions of the same worked case is not transfer unless conversion itself is tested).
- NO HANDED-OVER REASONING: Withhold the inference being tested. Give genuine inputs/models, not intermediate steps that follow from them. Early checks may name a tool when recall isn't the goal, provided applying it leaves real work; later transfer should leave tool choice to the reader.
- TEST THE INTENDED ABILITY: Match the learning goal, not calculation count. Don't rely solely on mechanical substitution for conceptual understanding — include options distinguishing explanations, representations, assumptions, or cases.
- NO BYPASSABLE CONCEPT: For questions built around a specific technique/identity, check whether a raw direct computation skips it just as easily. If so, reshape the setup so the taught idea is genuinely the fastest or only clean route.
- CONCISENESS: State givens and ask, then stop — cut setup narration, context recaps, and tool announcements. Don't repeat stem framing/variables inside every option.
- DISTRACTORS: Clearly wrong on reflection, never duplicates or equivalent under task-relevant equivalence (while keeping distinct coordinate answers distinct when coordinates are asked). When a result is independent of an apparently relevant parameter, include at least one distractor that depends on that parameter so the constant option isn't guessable.
- GETTING THE TARGET RIGHT: Double-check easy-to-flip distinctions (sign, direction, ordering, which role is which, add vs subtract). Confirm every section-bound question has a natural, non-contrived setup that yields a clean, defensible answer.


FINAL REVIEW (reread straight through in reading order before finalizing)

Catch document-wide issues that piece-by-piece drafting misses:
- Forward references: no question, tool block, or [REF] relies on anything introduced later.
- Motivation & derivation bridges: the opening sets a real purpose; every central derived result shows its choice, operation, intermediate relation, and conclusion (while definitions/supplied inputs show meaning and use).
- Notation & pacing: every first-use symbol, superscript, operation, convention, and scaled graph alias is explained before doing work; no unexplained shorthand inside explanations; justification fits scope without premature formalism.
- Domain distinctions (where relevant): procedures/stages track actual operations and state passed forward; statistical claims distinguish single events, distributions, and finite estimates; approximation validity holds across the modeled range.
- Questions & bonuses: progress from accessible checks to transfer; fresh under task-relevant equivalence; no handed-over inference, no answer leakage in prose/graphs/[REF], no bypassable techniques, distinct non-equivalent distractors; bonuses use only lesson + prerequisite tools; every [QUESTION] and [BONUS] has exactly one [ANSWER: X] matching a listed option and a [WHY] that agrees with it. Check each option on its own: solve the question again from the stem and confirm that no other option is also true ("which statement" questions fail this most often).
- Voice: no shouted words, exclamation marks, or sales talk.
- Graphs & tools: every central visual object has a helpful supported graph where first needed (or an explicit limitation) without duplicating graphs or misrepresenting domains; graph expressions use plain calculator syntax (no LaTeX, no |x|), defined sliders, purposeful ranges, valid single-span/plain-text axis & mark labels, and spaced " | "; tables avoid bare "|" inside math (use \\lvert \\rvert); every [CALLOUT] is non-empty, unnested, with valid tone/collapsed/unique ASCII id, every [REF] resolves to an earlier anchor, and no cited rule, condition or result from a callout is left as plain text.

Fix anything this pass catches before delivering the final file.`;
}
