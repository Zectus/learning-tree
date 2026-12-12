/* ═══════════════════════════════════════════════════════════
   STUDY TRACK PROMPT — text templates for designing multi-tree
   personalized study tracks (hybrid catalog + custom trees).
   Reuses TREE_CALIBRATION_METHOD and TREE_FINAL_MESSAGE_RULE from
   tree-prompt.js so calibration stays consistent across scales.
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

const TRACK_DESIGN_RULES = `HOW A STUDY TRACK WORKS

A study track is a curated multi-tree roadmap (typically 2 to 15 trees) connecting a learner's real starting knowledge to a larger destination — such as a multi-subject goal, a university course syllabus, an exam track, or a bridge across stages. Each entry in "trees" represents one full learning tree (~4-6 weeks, ~10-25 lessons), NOT an individual lesson node.

HYBRID CATALOG + CUSTOM TREES

1. Prefer existing Mathematics catalog IDs ("math_...") whenever a tree in the catalog below matches the needed subject and stage. For a catalog tree, you only need "id" (exact ASCII ID from the catalog) and an optional short "note" tailored to this learner (plus optional "optional": true or extra "requires" if a custom tree feeds into it). The app automatically pulls the catalog tree's title, stage, scope, built-in lessons, and prerequisite edges.
2. Create custom trees (with a unique lowercase snake_case "id" NOT starting with "math_", plus "name", "stage", "scope", and "requires") whenever the learner's goal needs subjects outside the Mathematics catalog (e.g., physics, computer science, machine learning, economics, history) OR a specialized math topic not covered by any catalog entry.
3. Valid "stage" values for custom trees: "elementary", "secondary", "university", "advanced", "graduate".
4. Mark enrichment or stretch trees with "optional": true (omit when required). Never make a required tree depend on an optional tree.
5. Keep "requires" acyclic, using only IDs present in this track's "trees" list. For catalog-to-catalog links, the app already computes prerequisite edges automatically from the catalog; only include "requires" when linking custom trees or adding an explicit cross-subject dependency.
6. Write a crisp 1-sentence "note" on trees where it helps the learner understand *why* that tree is included, what slice of it matters most, or what they can skim given their background.

SCOPE CHECK (STUDY TRACK VS. SINGLE TREE — LOOSE SAFEGUARD)

Use judgment during calibration. If it turns out the learner really only needs ONE focused 4-6 week subject (for example, they already have the prerequisites for their target, or their attached file is a single topic/paper rather than a multi-subject curriculum), tell them plainly before generating and let them choose:
- (a) Build a single focused prerequisite tree right here in this same conversation using the single-tree JSON format ({ "topic": "...", "language": "...", "nodes": [{ "id": "...", "label": "...", "explanation": "...", "requires": [...] }] }, downloadable as <slug>-tree.json — the app's import box accepts single trees too), OR
- (b) Build a compact multi-tree track anyway if they want surrounding preparation or follow-up trees.

Otherwise, once calibration is complete, validate the JSON (strict JSON, "kind": "track", non-empty "name" and "trees", exact catalog IDs for catalog trees, "name"+"scope"+"stage" on custom trees, acyclic "requires") and deliver it as a downloadable .json file.`;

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
  // Also include same-subbranch siblings (e.g., Classical Fourier next to Fourier Transforms)
  if (target.parent && Array.isArray(target.parent.leaves)) {
    for (const sib of target.parent.leaves) ids.add(sib.id);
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
    for (const leaf of matching) {
      const prep = (leaf.recommendedPreparation || []).filter(p => !filterIds || filterIds.has(p));
      const prepStr = prep.length ? ` | prep: ${prep.join(', ')}` : '';
      lines.push(`- ${leaf.id} | ${leaf.name} (${leaf.stage}) — ${leaf.scope}${prepStr}`);
    }
  }
  return lines.join('\n');
}

function renderTrackPrompt({ goal, fileSlug, language, languageClause, targetContext = '', catalogText = '' }) {
  return `You are designing a personalized multi-tree Study Track (collection of learning trees) for the goal: ${goal}

Deliver this as a downloadable file named ${fileSlug}-track.json — not as JSON pasted into chat as text. Do all planning and double-checking in your thinking; ${TREE_FINAL_MESSAGE_RULE}
${languageClause}
${targetContext ? `\n${targetContext}\n` : ''}
CALIBRATE THE LEARNER'S STARTING POINT AND GOAL

Before selecting trees, calibrate what the learner actually knows and what depth they want (e.g., practical/applied vs. rigorous/graduate, self-study vs. course/exam prep). Remember that learners often have uneven backgrounds across branches (for instance, calculus + physics familiarity without formal real analysis).

${TREE_CALIBRATION_METHOD}

${TRACK_DESIGN_RULES}

AVAILABLE MATHEMATICS CATALOG TREES (use exact IDs when matching; create custom trees for anything outside this list)

${catalogText}

OUTPUT SCHEMA

${TRACK_SCHEMA_SUMMARY.replace('"English"', JSON.stringify(language || 'English'))}

Begin with calibration and wait for the person's answers. Once their starting point and destination are clear, design, validate, and deliver the track JSON (or a single-tree JSON if they choose that instead) in this conversation.`;
}

function renderTrackPromptFromFile({ catalogText = '' } = {}) {
  return `You are designing a personalized multi-tree Study Track (collection of learning trees) based on the file(s) attached to this conversation — such as a university syllabus, curriculum guide, exam reading list, textbook table of contents, or broad project brief.

Read every attached file in full before designing the track. Identify the full set of subjects required to cover the material and map math topics onto existing catalog IDs wherever they fit, creating custom trees for non-math or specialized topics.

Deliver this as a downloadable file named <short_snake_case_slug>-track.json — not as JSON pasted into chat as text. Do all reading, planning, and double-checking in your thinking; ${TREE_FINAL_MESSAGE_RULE}

Use the source's language for track name, tagline, description, notes, and custom tree fields (keeping JSON keys and "math_..." catalog IDs in exact ASCII).

CALIBRATE THE LEARNER, NOT JUST THE SYLLABUS

Use the attached file(s) to identify what subjects the curriculum requires, then ask concise checkpoint questions to see which foundations the learner already has and whether they want the full syllabus or only the gaps leading to a specific part.

${TREE_CALIBRATION_METHOD}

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

  let targetContext = '';
  let filterIds = null;
  if (targetId && typeof mathItems !== 'undefined' && mathItems.has(targetId)) {
    const target = mathItems.get(targetId);
    filterIds = collectMathAncestorCone(targetId);
    targetContext = `TARGET TREE IN EXPLORE TREES\nTarget: ${target.name} (id: ${target.id}, stage: ${target.stage})\nScope: ${target.scope}\nFocus calibration on where along this target's prerequisite cone (and sibling classical/applied alternatives listed below) the learner actually starts. Include only the trees they genuinely need — do not blindly dump the entire ancestor cone if they already know the lower levels or prefer an accessible alternative.`;
  }
  const catalogText = buildMathCatalogReference(filterIds);
  return renderTrackPrompt({ goal: cleanGoal, fileSlug, language: lang, languageClause, targetContext, catalogText });
}

function buildTrackPromptFromFile() {
  return renderTrackPromptFromFile({ catalogText: buildMathCatalogReference(null) });
}
