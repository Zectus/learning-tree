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
   4. State each rule once, in the section where it is used. An
      earlier version repeated its rules in the plan, the structure
      notes and the final review, and had picked up conditions that
      only made sense for one subject. FINAL REVIEW lists actions to
      take, not the rules again. The October 2026 study (commit
      e268c40) compared revisions blind: the shorter, more consistent
      one won, and adding instructions made some topics worse.
   5. DOCUMENT STRUCTURE describes what the best lessons did: open on
      one small concrete case, work it with known tools, name the idea
      afterwards, and come back to it. Keep that when trimming. Do not
      call it a "situation" or ask for real-world examples: the reader
      already wants to learn, so an opening is there to make the idea
      understandable, not to motivate it, and stories come off forced.
   6. Graphs need a positive trigger, not just permission. When the
      tools paragraph only said graphs were optional and not to force
      them, the model took that as a reason never to draw one, even
      for sections whose whole subject is a shape. The paragraph now
      says graphs are the default wherever a section's central object
      has a shape, and the final review checks for the omission. Keep
      that framing when editing, and keep the trigger stated in terms
      of kinds of object (function, curve, surface, field, points and
      lines), never a named topic (see rule 1). The graph syntax is
      parsed by parseGraphBody in tools.js, and the names allowed in
      expressions are checked by lesson-validator.js; keep all three
      in sync.
═══════════════════════════════════════════════════════════ */
function renderNodePrompt({ topic, nodeId, prereqLine, leadsToLine, treeTopicLine, explanationLine, languageClause, deliveryInstruction }) {
  return `You are producing a plain-text learning document (.txt) for the topic: ${topic}

${deliveryInstruction || `Deliver this as a downloadable file named ${nodeId}.txt — NOT pasted into the chat as text. (If you are in a workspace/coding chat with file tools rather than a web chat with file attachments, write ${nodeId}.txt to disk and reply with only the file link.) Do all planning, drafting, and double-checking in your thinking; your visible reply should contain nothing but the file itself — no preamble, no summary, no commentary before or after it.`}

The reader is an average student meeting this material for the first time, with the background given in CONTEXT. The lesson works if that reader can use the idea afterwards, not only recognize it. Let length follow from that goal.

CONTEXT
${treeTopicLine}
${explanationLine}
${prereqLine}
${leadsToLine}


PLAN FIRST

- Read CONTEXT as a goal and a boundary. Name the ability the lesson is for, order the listed content into a progression that builds it, give central ideas more room than supporting cases, and leave out excluded methods and later topics.
- Sort every central statement into a definition (explain what it means and what it is for), a supplied fact (state it as given), or a consequence (derive it). For each consequence, plan the bridge: the choice made, why it helps, the operation performed, and the intermediate relation that leads to the conclusion.
- Choose the opening case: the simplest one in which the central idea is already visible, and which later sections can use again.
- List every symbol, term and convention the reader has not met. Explain each just before it is first needed, with a small example if that helps, and drop notation that saves little. Everyday words used in a technical sense count as terms too, and so do names the lesson makes up for parts of its own example: they look harmless, so they are the ones that slip in unexplained. Give each a short "meaning ..." at first use, even if a reader could guess it, and when the general idea arrives, say which part of the example each formal term names.
- Solve every planned question yourself, wrong options included, before writing it.


DOCUMENT STRUCTURE

- Opening: start with one small, concrete case made of the topic's own objects, with actual values, and ask a plain question about it. Work it through in the first section using only what the reader already has. The formal term comes afterwards, as the name for something the reader has just done. Do not open with a survey of the subject, an outline, or a list of conventions.
- No motivation needed: the reader already wants to learn this, so do not argue that it is useful or wrap it in a real-world story. Bring in an outside setting only when it makes the idea easier to understand than the bare case would, with each part of it standing directly for a part of the idea. This applies to later examples and questions too.
- Thread: return to the opening case whenever a later section can use it, so each new idea answers something the reader has already seen. Change to another example when it stops fitting. By the end, the opening question has been answered in full.
- Each idea: go from an accessible case, through the argument, to the general statement, then a worked use, then a question. Let the argument produce a result before the finished rule is displayed. A formula followed by one check is not a derivation, and a few examples never prove a general claim.
- Reasoning: write out the step that carries the new idea and compress routine work the reader already knows. Phrases such as "it follows", "matching gives" or "as can be checked" must not stand in for the step being taught.
- Pacing: let the reader complete one clear use of the central idea before adding qualifications, further notation or special cases. State a limitation once, where it first matters. If a section carries too many new elements, spread them out instead of shortening the reasoning.
- Worked use belongs in conceptual lessons too: interpreting, predicting, telling cases apart, choosing a method. Use a contrasting case to meet the misreading a newcomer is most likely to make.
- Say what an argument does and does not establish: some cases or all of them, one observation or a pattern, an exact result or an approximation (and the range over which it stays good), a process or only the record of its outcome.
- Organize sections around learning steps, with no quota, and merge repetition.


QUESTION CONSTRUCTION RULES

Include as many main questions as it takes to check that every main idea can be used: applied to a new case, told apart from a similar idea, or chosen when it fits. Number them consecutively and place each at a natural pause after the teaching it needs, never in the middle of an argument and never collected at the end. After a question, move on to new content.

- Real work: answering must take something the reader does not already have in hand, such as a new case, a decision, or an unstated step. Simple questions suit simple ideas. Repeating a nearby sentence or table cell is the failure, and so is a worked case with the names changed.
- Progression: early checks may use a familiar structure with new values, and may name the tool. Later ones ask for interpretation, comparison, finding an error, or a new setup, and leave the choice of tool to the reader. Do not bring in unfamiliar objects just to add difficulty.
- Withhold the inference being tested. Give the data and the model, not the intermediate steps that follow from them.
- Test the idea itself. If a direct computation gets the answer as easily without the idea, change the setup. Not every question should be a calculation: let some options differ in explanation, representation or assumption.
- Stems: state what is given, ask, and stop. Do not repeat the stem inside the options.
- Wrong options: build each one from a slip a real reader would make, and make sure it is definitely wrong once thought through, not a duplicate or an equivalent form of another option. Use four options when a fifth would be filler. When the result does not depend on a quantity that looks relevant, include an option that does depend on it.
- Check the distinctions that flip easily: sign, direction, order, which role is which.
- Secrecy: teach the general idea on other cases first. A question's own solution, and the evaluation of its options, appear only in its [ANSWER: X] and [WHY], never in prose, tables, graphs or links elsewhere, including later sections.
- Letters: the app shuffles and relabels the options, so put the correct one wherever it falls and do not balance letters.

[WHY] is what a good tutor says once the reader has answered. It appears in a narrow card, so keep it short and easy to scan:
- First paragraph: the reasoning that settles the question, with the key step written out. Put a chain of algebra on its own \\[ ... \\] line rather than inside a sentence. When the correct option is a bare calculation, say where it starts, where it ends and why that settles the question, and give the reason for each step that is not plain arithmetic.
- Second paragraph, after a blank line: the specific slip behind the most tempting wrong option, then a few words on any other option whose failure is not already clear.
- Name an option by its content ("the option that adds the lengths"), never by letter or position. Do not open with praise or "The correct answer is".
- When a picture settles the question faster than words (a counterexample in the plane, a region, a crossing), put one [GRAPH] block between the paragraphs and say what to look at in it.

BONUS PRACTICE: after the last main question, add [BONUS N] questions for extra practice, as many as earn a place: harder variants, sharper edge cases, surprising special cases, or connections that are not obvious. They follow the same rules and need only this lesson and what came before it, never a later topic, an unstated theorem or a new convention.


OUTPUT FORMAT (follow exactly — a parser reads this file)

Plain .txt only:
- No markdown (no **, ##, backticks, * bullets or _italics_), no HTML, no code blocks.
- Calm, even voice. No ALL-CAPS words for emphasis (acronyms are fine, and so is NOT in a question stem), no exclamation marks, no announcing that something is amazing, crucial, or beautiful, and few "Notice that" openers. If a word carries weight, build the sentence so it lands there.
- Use plain paragraphs, numbered lists ("(1) ..." or "1. ..."), hyphen lists ("- ..."), and the block markers below.

Section headers, in sentence case and plain words without math:
=== SECTION N: Section title ===

The very first line of the file must be "=== SECTION 1: Section title ===", with nothing before it.

Main questions:

[QUESTION N]
[ANSWER: X]
Question text here, with \\( LaTeX \\) as needed.

(A) first option
(B) second option
(C) third option
(D) fourth option
(E) fifth option
[WHY]
Why the answer holds.

The slip behind the tempting wrong option.
[/WHY]
[/QUESTION]

Each option stays on one line. Bonus questions use the same layout between [BONUS 1] and [/BONUS], numbered from 1.

FIVE TOOLS

Use math, tables, timelines, and callouts only when the material calls for them. Graphs are different — they are the default, not an extra: whenever a section's central object has a shape (a function, curve, surface, field, relationship between two quantities, or configuration of points and lines), draw it where that section first works with it, so the reader sees the object while the prose analyzes it. Reuse an existing graph when it serves a later step. Do not force a graph onto purely symbolic or non-visual work, and never distort an object to fit the format: use another accurate illustration or explain the limitation.

- Math: inline \\( ... \\), display \\[ ... \\] on its own line. Apply it to every mathematical symbol, single variables included, so prose never drifts into bare ASCII (r_u, F · n). Bold vectors are \\(\\mathbf{}\\), never **.

- Tables (for multi-item comparisons or compact reference values):
[TABLE]
Header A | Header B | Header C
Row 1 col A | Row 1 col B | Row 1 col C
[/TABLE]
  First line is the header. Separate columns with spaced " | ". For absolute value inside cells use \\lvert ... \\rvert (never \\|, which is a norm). Keep cells concise.

- Timelines (for chronologies or ordered stages), one item per line:
[TIMELINE]
Marker 1 | Description
Marker 2 | Description
[/TIMELINE]

- Callouts and cross-references (sparingly, for statements the reader will want to find again: key definitions, rules, theorems, axioms, pitfalls, or self-contained proofs):
[CALLOUT]
id: short_anchor_id
label: Category label
title: Specific name (optional)
tone: key

Statement text, with \\( math \\) as needed.

(1) First numbered condition, premise, or property.
(2) Second numbered condition, premise, or property.
[/CALLOUT]
  A definition must make sense read alone, since links show it out of context: name every object it talks about, and what kind of thing it is (a collection of what, a function from what to what), before referring back to it, so "the" or "its" never points to something not yet introduced.
  All header lines are optional and sit at the top before the body:
  - id: unique ASCII slug (letters, digits, "_", "-") if later prose links back; omit otherwise.
  - label: short category eyebrow in the document's language (definition, rule, theorem, proof, pitfall, etc.).
  - title: optional heading (may include inline \\( ... \\)).
  - tone: "key" (default, core formal statements), "note" (quieter card for remarks, intuition, illustrations, proofs), or "caution" (sharp pitfalls/edge cases).
  - collapsed: "true" (omit otherwise) to start collapsed (good for optional proofs or secondary checks).
  Numbered items ("(1) ..." or "1. ...") inside an id'd callout are addressable as "id.1", "id.2", etc. Link back in prose with:
  [REF: short_anchor_id | visible link text]   or   [REF: short_anchor_id.1 | visible link text]
  Whenever prose or a [WHY] leans on a numbered item or a named statement from an earlier callout ("by rule (3)", "the test above"), make those words the link, every time, so the reader can look at it without scrolling back.
  Keep visible text natural (no "]" inside), and link only to callouts that come earlier. Never nest [CALLOUT] inside [CALLOUT], [QUESTION], or [BONUS]. In a question stem, never add a [REF: ...] whose peek card reveals what the question tests.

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
  - Expressions (trace, fill, z, u, v, point and segment coordinates) are plain calculator notation, no LaTeX. Available: + - * / ^, sqrt, cbrt, abs, exp, log (natural; there is no ln), log10, sin, cos, tan, asin, acos, atan, atan2(y, x), sinh, cosh, tanh, min, max, floor, ceil, sign, and the constants pi and e. Write every product before a bracket with * (x*(x + 1)), powers after the call (sin(x)^2), and cbrt(x) for a cube root of negative x.
  - Conditionals are condition ? value : value, combined with "and" / "or". Use them only for values the text establishes, never to invent a value at an undefined point.
  - Variables are x (function2d, fill), t (parametric2d), x and y (surface3d, vectorfield2d), plus any slider defined in that graph. Points and segments use only numbers and sliders. xrange, yrange, trange and slider values are plain decimal numbers (6.283, not 2*pi).
  - Captions: title and trace/fill label may mix words and \\( ... \\). xlabel, ylabel, point label and segment label are EITHER one single \\( ... \\) span OR plain text with no math, and short. zlabel is plain text. Point and segment labels are optional.
  - Use function2d with independent axes for profiles of different quantities, and parametric2d (or aspect: equal) when shape or angle matters.
  - Pick bounds that show the feature, mark the points and segments the prose uses, and keep to one idea and few curves per graph. Say how the quantities in the prose map to the plot. Never plot or mark what a nearby question tests, except inside that question's own [WHY], and never delete a visible interval to fake a missing point.
${languageClause}

FINAL REVIEW (before delivering)

(1) Read the file from the top as the reader. Is anything used before it is explained, section titles included? For each "the ..." and "its ...", can the reader point to what it refers to? Does each derived result show its bridge? Is any section carrying too much at once?
(2) Cover the answers and solve every question again from its stem, testing each option on its own. Exactly one may be true ("which statement" questions fail this most often). [ANSWER: X] must name that option, the [WHY] must agree with it, and nothing else in the file may give it away.
(3) Check that every central visual object has a graph where it is first needed, and that every graph follows the syntax rules.
(4) Check the markup: every block closed, one [ANSWER: X] and one [WHY] in every [QUESTION] and [BONUS], every [REF] pointing to an earlier callout, every cited rule or condition from a callout linked, equal column counts in each table, no markdown.

If you can run code, do (4) with a short script and recompute the numerical answers in (2) as well. Fix whatever this finds, then deliver the final file.`;
}
