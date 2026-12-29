/* Structural lesson validator used by single-lesson clipboard/file import.
   Validates recoverable lesson syntax and block shapes, not subject accuracy. */
const VALID_GRAPH_TYPES = new Set(['function2d', 'parametric2d', 'surface3d', 'vectorfield2d']);
const VALID_CALLOUT_TONES_FMT = new Set(['key', 'note', 'caution']);
const CALLOUT_HEADER_LINE_RE = /^(id|label|title|tone|collapsed):\s*(.*)$/i;

/* Names math.js can evaluate in a graph expression. The list the prompt gives
   the writer (node-prompt.js) is a subset; anything outside this one leaves the
   graph blank, so it is reported on import instead. */
const GRAPH_FUNCTIONS = new Set(('sin cos tan sec csc cot asin acos atan atan2 asec acsc acot sinh cosh tanh sech csch coth '
  + 'asinh acosh atanh exp expm1 log log2 log10 log1p sqrt cbrt nthRoot pow abs sign floor ceil round fix mod min max '
  + 'hypot gamma factorial erf square cube').split(' '));
const GRAPH_CONSTANTS = new Set(['pi', 'PI', 'e', 'E', 'tau', 'phi', 'and', 'or', 'not', 'xor', 'mod', 'true', 'false']);
const GRAPH_VARIABLES = { function2d: ['x'], parametric2d: ['t'], surface3d: ['x', 'y'], vectorfield2d: ['x', 'y'] };

/* What is wrong with one graph expression, or '' when every name is known. */
function graphExpressionProblem(expr, variables) {
  if (/&&|\|/.test(expr)) return 'use abs(...) for absolute value and "and" / "or" to combine conditions';
  for (const [, name, paren] of expr.matchAll(/(?<![A-Za-z_])([A-Za-z_]\w*)\s*(\()?/g)) {
    if (GRAPH_CONSTANTS.has(name) && !paren) continue;
    if (GRAPH_FUNCTIONS.has(name)) {
      if (!paren) return `write ${name} with its input in brackets, and any power after them, as in ${name}(...)^2`;
    } else if (variables.has(name)) {
      if (paren) return `write the product as ${name}*(...)`;
    } else if (!GRAPH_CONSTANTS.has(name)) {
      if (name === 'ln') return 'use log(...) for the natural logarithm';
      return `"${name}" is not a known function, variable or slider`;
    }
  }
  return '';
}

function validateLessonStructure(content) {
  const errors = [];
  if (typeof content !== 'string' || !content.trim()) {
    return { valid: false, errors: ['Lesson text is empty.'] };
  }
  if (!/^===\s*(?:SECTION|SECCI[OÓ]N)\s+1[:.]\s*.+?\s*===/i.test(content.trim())) {
    errors.push('Lesson must start with a "=== SECTION 1: Title ===" header.');
  }
  const stack = [], ids = new Set();
  for (const [, closing, tagRaw, number] of content.matchAll(/\[(\/?)(QUESTION|BONUS|TABLE|TIMELINE|GRAPH|CALLOUT|WHY)(?:\s+(\d+))?\]/gi)) {
    const tag = tagRaw.toUpperCase();
    if (closing) {
      const top = stack.pop();
      if (top !== tag) {
        errors.push(top ? `Expected [/${top}] before [/${tag}].` : `Unexpected closing [/${tag}] tag.`);
      }
    } else {
      if (tag === 'CALLOUT' && stack.some(parent => parent === 'CALLOUT' || parent === 'QUESTION' || parent === 'BONUS')) {
        errors.push(`[CALLOUT] cannot be nested inside [${stack[stack.length - 1]}].`);
      }
      if (tag === 'WHY' && !['QUESTION', 'BONUS'].includes(stack.at(-1))) errors.push('[WHY] must be inside a [QUESTION] or [BONUS] block.');
      if (tag === 'QUESTION' || tag === 'BONUS') {
        const num = Number(number);
        if (!number || num < 1) errors.push(`[${tag}] must have a positive number.`);
        else if (ids.has(tag + ':' + num)) errors.push(`Duplicate [${tag} ${num}] block.`);
        else ids.add(tag + ':' + num);
      }
      stack.push(tag);
    }
  }
  for (const open of stack) errors.push(`Unclosed [${open}] block.`);
  if (![...ids].some(id => id.startsWith('QUESTION:'))) {
    errors.push('Lesson must include at least one [QUESTION N] block.');
  }

  for (const [, kindRaw, num, block] of content.matchAll(/\[(QUESTION|BONUS)\s+(\d+)\]([\s\S]*?)\[\/(?:QUESTION|BONUS)\]/gi)) {
    const label = `[${kindRaw.toUpperCase()} ${num}]`;
    // Explanations are optional: lessons written before they existed still open.
    const body = block.replace(/\[WHY\][\s\S]*?\[\/WHY\]/gi, '');
    if (/\[WHY\]\s*\[\/WHY\]/i.test(block)) errors.push(`${label} has an empty [WHY].`);
    const answers = [...body.matchAll(/\[ANSWER:\s*([A-E])\]/gi)];
    if (answers.length !== 1) errors.push(`${label} must have exactly one [ANSWER: A-E] tag.`);
    const choices = [...body.matchAll(/^\(([A-E])\)[\t ]+([^\r\n]*)/gim)];
    const letters = choices.map(m => m[1].toUpperCase());
    if (choices.length < 2) errors.push(`${label} must have at least 2 answer options.`);
    if (new Set(letters).size !== letters.length) errors.push(`${label} has duplicate answer option letters.`);
    if (choices.some(m => !m[2].trim())) errors.push(`${label} has an empty answer option.`);
    if (answers.length === 1 && !letters.includes(answers[0][1].toUpperCase())) {
      errors.push(`${label} answer (${answers[0][1].toUpperCase()}) does not match any option.`);
    }
    const question = body.replace(/\[ANSWER:[^\]]+\]/gi, '').replace(/^\([A-E]\)[\t ]+[^\r\n]*/gim, '').trim();
    if (!question) errors.push(`${label} is missing its question text.`);
  }

  let graphIdx = 0;
  for (const [, body] of content.matchAll(/\[GRAPH\]([\s\S]*?)\[\/GRAPH\]/gi)) {
    graphIdx++;
    const label = `[GRAPH #${graphIdx}]`;
    const typeMatch = body.match(/^type:\s*(.+)$/im);
    const type = typeMatch ? typeMatch[1].trim().toLowerCase() : 'function2d';
    if (!VALID_GRAPH_TYPES.has(type)) {
      errors.push(`${label} has unsupported type "${type}".`);
    } else if ((type === 'function2d' || type === 'parametric2d') && !/^trace:\s*\S/im.test(body)) {
      errors.push(`${label} (${type}) requires at least one trace: line.`);
    } else if (type === 'surface3d' && !/^z:\s*\S/im.test(body)) {
      errors.push(`${label} (surface3d) requires a z: expression.`);
    } else if (type === 'vectorfield2d' && (!/^u:\s*\S/im.test(body) || !/^v:\s*\S/im.test(body))) {
      errors.push(`${label} (vectorfield2d) requires both u: and v: expressions.`);
    }
    for (const [, rk, rv] of body.matchAll(/^(xrange|yrange|trange):\s*(.+)$/gim)) {
      const parts = rv.split(',').map(s => Number(s.trim()));
      if (parts.length !== 2 || !parts.every(Number.isFinite) || parts[0] >= parts[1]) {
        errors.push(`${label} has invalid ${rk.toLowerCase()} "${rv.trim()}".`);
      }
    }
    const sliders = [...body.matchAll(/^[ \t]*slider:[ \t]*([A-Za-z_]\w*)/gim)].map(m => m[1]);
    const curveNames = new Set([...(GRAPH_VARIABLES[type] || []), ...sliders]);
    const markNames = new Set(sliders); // points and segments have no running variable
    for (const [, rawKey, line] of body.matchAll(/^[ \t]*(trace|fill|z|u|v|point|segment):[ \t]*([^\r\n]+)/gim)) {
      const key = rawKey.toLowerCase(), expr = line.split(/\s\|\s/)[0];
      if (/\\[a-zA-Z()]/.test(expr)) {
        errors.push(`${label} ${key} expression must use plain ASCII math, not LaTeX.`);
        continue;
      }
      const problem = graphExpressionProblem(expr, key === 'point' || key === 'segment' ? markNames : curveNames);
      if (problem) errors.push(`${label} ${key} "${expr.trim()}" cannot be drawn: ${problem}.`);
    }
    for (const [, name, range] of body.matchAll(/^[ \t]*slider:[ \t]*(\S+).*?\srange:[ \t]*([^\r\n|]+)/gim)) {
      const ends = range.split(',').map(s => Number(s.trim()));
      if (ends.length !== 2 || !ends.every(Number.isFinite) || ends[0] >= ends[1]) {
        errors.push(`${label} slider ${name} needs a range of two plain numbers, smallest first.`);
      }
    }
  }

  let tableIdx = 0;
  for (const [, body] of content.matchAll(/\[TABLE\]([\s\S]*?)\[\/TABLE\]/gi)) {
    tableIdx++;
    const rows = body.split('\n').map(l => l.trim()).filter(Boolean).map(l => l.split(/\s\|\s/).length);
    if (rows.length < 2) errors.push(`[TABLE #${tableIdx}] must have a header and at least one data row.`);
    else if (rows.some(cols => cols !== rows[0])) errors.push(`[TABLE #${tableIdx}] rows have inconsistent column counts.`);
  }

  let calloutIdx = 0;
  const calloutAnchors = new Set();
  const seenCalloutIds = new Set();
  for (const [, rawBody] of content.matchAll(/\[CALLOUT\]([\s\S]*?)\[\/CALLOUT\]/gi)) {
    calloutIdx++;
    const label = `[CALLOUT #${calloutIdx}]`;
    const lines = rawBody.replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    let calloutId = '';
    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed) { i++; continue; }
      const m = trimmed.match(CALLOUT_HEADER_LINE_RE);
      if (!m) break;
      const key = m[1].toLowerCase(), val = m[2].trim();
      if (key === 'id') {
        if (!/^[a-z0-9_-]+$/i.test(val)) {
          errors.push(`${label} has invalid id "${val}" (use letters, numbers, "_" or "-").`);
        } else {
          const normId = val.toLowerCase();
          if (seenCalloutIds.has(normId)) errors.push(`${label} duplicates callout id "${normId}".`);
          else { seenCalloutIds.add(normId); calloutId = normId; }
        }
      } else if (key === 'tone' && !VALID_CALLOUT_TONES_FMT.has(val.toLowerCase())) {
        errors.push(`${label} has unsupported tone "${val}" (use key, note, or caution).`);
      } else if (key === 'collapsed' && !/^(true|false)$/i.test(val)) {
        errors.push(`${label} collapsed must be "true" or "false".`);
      }
      i++;
    }
    const bodyText = lines.slice(i).join('\n').trim();
    if (!bodyText) errors.push(`${label} is missing its body text.`);
    if (calloutId) {
      calloutAnchors.add(calloutId);
      const bodyLines = bodyText.replace(/\[TABLE\][\s\S]*?\[\/TABLE\]/gi, '').split('\n');
      const parenNums = [], dotNums = [];
      for (const bl of bodyLines) {
        const t = bl.trim();
        const pm = t.match(/^\((\d{1,3})\)\s+\S/);
        if (pm) { parenNums.push(pm[1]); continue; }
        const dm = t.match(/^(\d{1,3})\.\s+\S/);
        if (dm) dotNums.push(dm[1]);
      }
      if (parenNums.length >= 2 || (parenNums.length === 1 && parenNums[0] === '1')) {
        parenNums.forEach(n => calloutAnchors.add(`${calloutId}.${n}`));
      }
      if (dotNums.length >= 2) {
        dotNums.forEach(n => calloutAnchors.add(`${calloutId}.${n}`));
      }
    }
  }

  for (const [, rawInner] of content.matchAll(/\[REF:([^\]]*)\]/gi)) {
    const inner = rawInner.trim();
    const pipeIdx = inner.indexOf('|');
    const targetRaw = (pipeIdx === -1 ? inner : inner.slice(0, pipeIdx)).trim();
    const visible = pipeIdx === -1 ? targetRaw : inner.slice(pipeIdx + 1).trim();
    if (!/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)?$/i.test(targetRaw)) {
      errors.push(`[REF:${rawInner}] has an invalid target id.`);
    } else if (!visible) {
      errors.push(`[REF: ${targetRaw}] is missing visible link text after "|".`);
    } else if (!calloutAnchors.has(targetRaw.toLowerCase())) {
      errors.push(`[REF: ${targetRaw}] does not match any [CALLOUT] id or numbered item.`);
    }
  }

  return { valid: errors.length === 0, errors };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { validateLessonStructure };
}
