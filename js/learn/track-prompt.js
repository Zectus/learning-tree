/* ═══════════════════════════════════════════════════════════
   STUDY TRACK PROMPT — purpose-built text templates for designing
   personalized multi-tree study tracks (hybrid catalog + custom trees).
   Uses rich context from MATH_COLLECTION, catalogIndex (built-in trees),
   and libraryCache/progressCache (the learner's existing trees) so
   targeted tracks give the AI real structural awareness rather than a
   plain title.
═══════════════════════════════════════════════════════════ */

const TRACK_SCHEMA_SUMMARY = `{
  "kind": "track",
  "name": "Short descriptive track title",
  "tagline": "One-line summary of the track",
  "description": "2-3 sentences on the starting point, destination, and how the trees fit together.",
  "language": "English",
  "trees": [
    {
      "id": "math_classical_fourier_series_and_transforms",
      "note": "Why this existing catalog tree is in the learner's path or what to focus on."
    },
    {
      "id": "custom_topic_slug",
      "name": "Custom Tree Title (only for topics not in the catalog)",
      "stage": "university",
      "scope": "Concise 1-2 sentence bounded scope (roughly 4-6 weeks) for this custom tree.",
      "requires": ["math_classical_fourier_series_and_transforms"],
      "note": "How this custom tree connects to the learner's goal.",
      "optional": true
    }
  ]
}`;

const TRACK_FINAL_DELIVERY_RULE = `the calibration questions described below come first, as ordinary conversation — but once the study track is designed, your final message should contain nothing but the downloadable file itself, no preamble, no summary, no commentary before or after it.`;

const TRACK_CALIBRATION_METHOD = `Ask concrete checkpoint questions to locate what the learner can actually do and what depth they want (e.g., practical/applied vs. proof-based/graduate, self-study vs. course/exam prep). Prefer a small interpretation, distinction, or task they can attempt over asking whether they are comfortable with a named topic. Course names and reports of having seen a technique are clues, not evidence that its needed operations are available. Make each task understandable without knowing the answer, and allow the person to say they do not know.

Ask one checkpoint at a time, or a few together only when they probe tightly related abilities. Wait for the person's reply before asking the next question or building the track. Use selectable options if the chat supports them; ordinary text works otherwise. Remember that learners often have uneven backgrounds across branches (for example, calculus and physics fluency without formal real analysis or proof writing) — check separate branches separately rather than assuming a single uniform level.

Stop calibrating as soon as you can place the learner's real starting point on each needed branch and agree on the destination depth. Do not repeat a long survey once the entry boundary is clear. Continue to design and deliver the finished study track file in this same conversation without asking the learner to re-paste the prompt.`;

const TRACK_DESIGN_RULES = `HOW A STUDY TRACK WORKS

A study track is a curated multi-tree roadmap (typically 2 to 15 trees) connecting a learner's real starting point to a larger destination — such as reaching an advanced math tree cleanly, covering a university syllabus, preparing for an exam, or bridging across fields. Each entry in "trees" represents one full learning tree (~4-6 weeks, ~10-25 lessons), NOT an individual lesson node.

HYBRID CATALOG + CUSTOM TREES

1. Prefer existing Mathematics catalog IDs ("math_...") whenever a catalog tree matches the needed subject and stage. For a catalog tree, provide its exact ASCII "id" and a short learner-specific "note" (plus optional "optional": true or extra "requires" if a custom tree feeds into it). The app automatically pulls its title, stage, scope, built-in lessons, and catalog prerequisite edges. Trees marked [ready to open] already include built-in interactive lessons, so prefer them when they genuinely fit the learner's path.
2. Create custom trees (unique lowercase snake_case "id" NOT starting with "math_", plus "name", "stage", "scope", and "requires") whenever the goal needs subjects outside the Mathematics catalog (e.g., physics, computer science, machine learning, economics, engineering, history) OR a specialized bridge/math topic not covered by the catalog.
3. Valid "stage" values for custom trees: "elementary", "secondary", "university", "advanced", "graduate".
4. Mark enrichment, stretch, or deep-dive trees with "optional": true (omit when required). Never make a required tree depend on an optional tree.
5. Keep "requires" acyclic, using only IDs present in this track's "trees" list. For catalog-to-catalog links, the app already computes induced prerequisite edges automatically from the catalog; only include "requires" when linking custom trees or adding an explicit cross-subject dependency.
6. Write a crisp 1-sentence "note" on each tree explaining *why* it is in this learner's path, which slice matters most for their goal, or what they can skim given their calibrated background.

SCOPE CHECK (STUDY TRACK VS. SINGLE TREE — LOOSE SAFEGUARD)

Use judgment during calibration. If calibration shows the learner really only needs ONE focused 4-6 week subject (for example, they already have the prerequisites for their destination, or a single bridge tree gets them there directly, or their attached file is one paper/topic rather than a multi-subject curriculum), tell them plainly before generating and let them choose:
- (a) Build a single focused prerequisite tree right here in this same conversation using the single-tree JSON format ({ "topic": "...", "language": "...", "nodes": [{ "id": "...", "label": "...", "explanation": "...", "requires": [...] }] }, downloadable as <slug>-tree.json — the app's import box accepts single trees too), OR
- (b) Build a compact multi-tree track anyway if they want surrounding preparation or follow-up trees.

Otherwise, validate the final JSON (strict JSON, "kind": "track", non-empty "name" and "trees", exact catalog IDs for catalog trees, "name"+"scope"+"stage" on custom trees, acyclic "requires") and deliver it as a downloadable .json file.`;

function trackCatalogReadyTag(id) {
  if (typeof getCatalogEntry !== 'function') return '';
  const meta = getCatalogEntry(id);
  if (!meta) return '';
  const count = typeof builtinLessonCountFor === 'function' ? builtinLessonCountFor(id) : (Array.isArray(meta.lessons) ? meta.lessons.length : 0);
  return count > 0 ? ` [ready to open: ${count} lesson${count === 1 ? '' : 's'}]` : ' [ready to open]';
}

function formatCatalogTreeLine(leaf, filterIds = null) {
  const prep = (leaf.recommendedPreparation || []).filter(p => !filterIds || filterIds.has(p));
  const prepStr = prep.length ? ` | prep: ${prep.join(', ')}` : '';
  const diffStr = typeof leaf.difficulty === 'number' ? `, L${leaf.difficulty}/10` : '';
  const readyStr = trackCatalogReadyTag(leaf.id);
  return `- ${leaf.id} | ${leaf.name} (${leaf.stage}${diffStr})${readyStr} — ${leaf.scope}${prepStr}`;
}

function findMatchingCatalogTarget(goal) {
  if (typeof MATH_COLLECTION === 'undefined' || !goal) return null;
  const norm = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const target = norm(goal);
  if (!target) return null;
  for (const leaf of MATH_COLLECTION.leaves) {
    if (norm(leaf.id) === target || norm(leaf.name) === target) return leaf;
    if (typeof MATH_COLLECTION_ES !== 'undefined' && MATH_COLLECTION_ES[leaf.id]?.name && norm(MATH_COLLECTION_ES[leaf.id].name) === target) {
      return leaf;
    }
  }
  return null;
}

function collectMathAncestorCone(targetId) {
  if (typeof mathItems === 'undefined' || !mathItems.has(targetId)) return null;
  const target = mathItems.get(targetId);
  if (!target || target.children) return null;
  const ids = new Set([target.id]);
  const stack = [target.id];
  while (stack.length) {
    const cur = mathItems.get(stack.pop());
    for (const p of (cur?.recommendedPreparation || [])) {
      if (!ids.has(p)) { ids.add(p); stack.push(p); }
    }
  }
  // Include same-subbranch siblings (e.g., Classical Fourier next to Fourier Transforms)
  // AND direct downstream unlocks so the AI sees both accessible bridges and natural next steps.
  if (target.parent && Array.isArray(target.parent.leaves)) {
    for (const sib of target.parent.leaves) ids.add(sib.id);
  }
  for (const nextId of (target.leadsInto || [])) {
    const nextLeaf = mathItems.get(nextId);
    if (nextLeaf && !nextLeaf.children) ids.add(nextLeaf.id);
  }
  return ids;
}

function buildMathCatalogReference(filterIds = null) {
  if (typeof MATH_COLLECTION === 'undefined') return '';
  const lines = [];
  for (const branch of MATH_COLLECTION.children) {
    const matching = branch.leaves.filter(l => !filterIds || filterIds.has(l.id));
    if (!matching.length) continue;
    lines.push(`[${branch.name}]`);
    for (const leaf of matching) lines.push(formatCatalogTreeLine(leaf, filterIds));
  }
  return lines.join('\n');
}

function buildTargetedCatalogBrief(target, coneIds) {
  const stageLabel = (typeof MATH_STAGES !== 'undefined' && MATH_STAGES[target.stage]) || target.stage;
  const diffLabel = typeof target.difficulty === 'number' ? `, Level ${target.difficulty}/10` : '';
  const readyLabel = trackCatalogReadyTag(target.id);

  const directPreps = (target.recommendedPreparation || [])
    .map(id => mathItems.get(id))
    .filter(l => l && !l.children);
  const directPrepBlock = directPreps.length
    ? directPreps.map(l => formatCatalogTreeLine(l, coneIds)).join('\n')
    : '- None (this is an entry-point tree in the collection).';

  const siblings = (target.parent?.leaves || [])
    .filter(l => !l.children && l.id !== target.id);
  const siblingBlock = siblings.length
    ? `\n\nNEARBY ALTERNATIVES IN "${target.parent.name}" (lower-stage/applied bridges or closely related destinations)\n${siblings.map(l => formatCatalogTreeLine(l, coneIds)).join('\n')}`
    : '';

  const unlocks = (target.leadsInto || [])
    .map(id => mathItems.get(id))
    .filter(l => l && !l.children);
  const unlocksBlock = unlocks.length
    ? `\n\nIMMEDIATE NEXT STEPS THIS TREE UNLOCKS (optional extensions if the learner wants to go further)\n${unlocks.map(l => formatCatalogTreeLine(l, coneIds)).join('\n')}`
    : '';

  // Also summarize the ancestor cone in progressive difficulty order (stage bands) so the AI
  // can immediately read the ladder from foundations up to this target.
  const ancestorsOnly = [...coneIds]
    .filter(id => id !== target.id && !(target.leadsInto || []).includes(id))
    .map(id => mathItems.get(id))
    .filter(l => l && !l.children)
    .sort((a, b) => (a.difficulty || 0) - (b.difficulty || 0));
  const stageOrder = ['elementary', 'secondary', 'university', 'advanced', 'graduate'];
  const ladderLines = [];
  for (const st of stageOrder) {
    const group = ancestorsOnly.filter(l => l.stage === st);
    if (!group.length) continue;
    const heading = (typeof MATH_STAGES !== 'undefined' && MATH_STAGES[st]) || st;
    ladderLines.push(`  ${heading}: ${group.map(l => `${l.name} (${l.id})`).join(' · ')}`);
  }
  const ladderBlock = ladderLines.length
    ? `\n\nPREREQUISITE LADDER BY STAGE (lowest to highest)\n${ladderLines.join('\n')}`
    : '';

  return `TARGET TREE IN THE MATHEMATICS COLLECTION
Target: ${target.name} (id: ${target.id})
Subject path: ${target.path.join(' > ')}
Stage & difficulty: ${stageLabel}${diffLabel}${readyLabel}
Scope: ${target.scope}

DIRECT RECOMMENDED PREPARATION (suggestions, not rigid requirements)
${directPrepBlock}${siblingBlock}${unlocksBlock}${ladderBlock}

HOW TO USE THIS COLLECTION CONTEXT
- Use this exact prerequisite structure and nearby alternatives during calibration. Do NOT blindly dump the entire ancestor cone into the track.
- Locate where the learner actually stands on each branch leading into "${target.name}" (many learners know parts of calculus or linear algebra informally from physics/engineering without formal analysis or measure theory).
- If a lower-stage alternative in the same area (such as an applied/classical bridge tree) matches their goal better than a graduate measure-theoretic treatment, surface that choice explicitly during calibration and let them decide whether to aim for the classical route, the full rigorous route, or a bridge between them.
- Include only the trees the learner genuinely needs, plus optional stretch/follow-up trees marked "optional": true where helpful.`;
}

function buildLearnerLibraryContext() {
  if (typeof libraryCache === 'undefined' || !libraryCache) return '';
  const entries = Object.values(libraryCache).filter(Boolean);
  if (!entries.length) return '';
  const lines = [];
  for (const entry of entries.slice(0, 20)) {
    const name = typeof libraryEntryDisplayName === 'function' ? libraryEntryDisplayName(entry) : (entry.name || entry.data?.topic || 'Untitled');
    const cid = entry.data?.collectionId || entry.builtinId || '';
    const cidTag = cid ? ` (id: ${cid})` : '';
    let status = 'saved';
    const nodes = entry.data?.nodes;
    if (Array.isArray(nodes) && nodes.length === 0 && !entry.builtinId) {
      status = 'saved draft (not yet built)';
    } else if (typeof libraryProgressFor === 'function') {
      const prog = libraryProgressFor(entry);
      if (prog && prog.total > 0) status = `${prog.done}/${prog.total} lessons completed`;
    }
    lines.push(`- ${name}${cidTag}: ${status}`);
  }
  if (!lines.length) return '';
  return `LEARNER'S EXISTING TREES IN THIS APP (clues about what they already have or completed — still verify during calibration)\n${lines.join('\n')}`;
}

function renderTrackPrompt({ goal, fileSlug, language, languageClause, targetContext = '', learnerContext = '', catalogText = '' }) {
  const contextBlocks = [targetContext, learnerContext].filter(Boolean).join('\n\n');
  return `You are designing a personalized multi-tree Study Track (collection of learning trees) for the goal: ${goal}

Deliver this as a downloadable file named ${fileSlug}-track.json — not as JSON pasted into chat as text. Do all planning and double-checking in your thinking; ${TRACK_FINAL_DELIVERY_RULE}
${languageClause}${contextBlocks ? `\n${contextBlocks}\n` : ''}
CALIBRATE THE LEARNER'S STARTING POINT AND GOAL

${TRACK_CALIBRATION_METHOD}

${TRACK_DESIGN_RULES}

AVAILABLE MATHEMATICS CATALOG TREES (use exact IDs when matching; create custom trees for anything outside this list)

${catalogText}

OUTPUT SCHEMA

${TRACK_SCHEMA_SUMMARY.replace('"English"', JSON.stringify(language || 'English'))}

Begin with calibration and wait for the person's answers. Once their starting point and destination are clear, design, validate, and deliver the track JSON (or a single-tree JSON if they choose that instead) in this conversation.`;
}

function renderTrackPromptFromFile({ learnerContext = '', catalogText = '' } = {}) {
  return `You are designing a personalized multi-tree Study Track (collection of learning trees) based on the file(s) attached to this conversation — such as a university syllabus, curriculum guide, exam reading list, textbook table of contents, or broad project brief.

Read every attached file in full before designing the track. Identify the full set of subjects required to cover the material and map math topics onto existing catalog IDs wherever they fit, creating custom trees for non-math or specialized topics.

Deliver this as a downloadable file named <short_snake_case_slug>-track.json — not as JSON pasted into chat as text. Do all reading, planning, and double-checking in your thinking; ${TRACK_FINAL_DELIVERY_RULE}

Use the source's language for track name, tagline, description, notes, and custom tree fields (keeping JSON keys and "math_..." catalog IDs in exact ASCII).
${learnerContext ? `\n${learnerContext}\n` : ''}
CALIBRATE THE LEARNER, NOT JUST THE SYLLABUS

Use the attached file(s) to identify what subjects the curriculum requires, then ask concise checkpoint questions to see which foundations the learner already has and whether they want the full syllabus or only the gaps leading to a specific part.

${TRACK_CALIBRATION_METHOD}

${TRACK_DESIGN_RULES}

AVAILABLE MATHEMATICS CATALOG TREES (use exact IDs when matching; create custom trees for anything outside this list)

${catalogText}

OUTPUT SCHEMA

${TRACK_SCHEMA_SUMMARY}

Begin by reading the attached file(s) and asking calibration questions, then wait for the person's answers before delivering the track JSON (or a single-tree JSON if one focused tree is a better fit).`;
}

function buildTrackPrompt(goal, language, targetId = null) {
  const cleanGoal = String(goal || '').trim();
  const fileSlug = typeof slugify === 'function' ? slugify(cleanGoal || 'study_track') : 'study_track';
  const lang = language || (typeof uiLanguage === 'string' && uiLanguage === 'es' ? 'Español' : 'English');
  const languageClause = `\nLANGUAGE\nWrite the track "name", "tagline", "description", per-tree "note" values, and any custom tree "name"/"scope" in ${lang}. Keep JSON keys, "kind": "track", "stage" keywords, and existing "math_..." catalog IDs in exact ASCII. Set "language": ${JSON.stringify(lang)}.\n`;

  let target = null;
  if (targetId && typeof mathItems !== 'undefined' && mathItems.has(targetId)) {
    const candidate = mathItems.get(targetId);
    if (candidate && !candidate.children) target = candidate;
  }
  // If the user opened Design a study track directly and typed an exact math collection tree name,
  // automatically enrich the prompt with the full target context!
  if (!target && cleanGoal) {
    target = findMatchingCatalogTarget(cleanGoal);
  }

  let targetContext = '';
  let filterIds = null;
  if (target) {
    filterIds = collectMathAncestorCone(target.id);
    targetContext = buildTargetedCatalogBrief(target, filterIds);
  }
  const learnerContext = buildLearnerLibraryContext();
  const catalogText = buildMathCatalogReference(filterIds);
  return renderTrackPrompt({ goal: cleanGoal, fileSlug, language: lang, languageClause, targetContext, learnerContext, catalogText });
}

function buildTrackPromptFromFile() {
  return renderTrackPromptFromFile({
    learnerContext: buildLearnerLibraryContext(),
    catalogText: buildMathCatalogReference(null),
  });
}
