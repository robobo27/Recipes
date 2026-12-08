/**
 * Attempts to repair common minor JSON syntax issues produced by local LLMs:
 * - unescaped newlines/tabs inside double-quoted strings
 * - trailing commas before `}` or `]`
 * - missing commas between adjacent array elements or object properties
 * - truncated output missing closing quotes / brackets / braces
 */
export function repairJsonText(raw: string): string {
  const s = raw.trim();
  if (!s) return s;

  const out: string[] = [];
  const stack: Array<'{' | '['> = [];
  let inString = false;
  let escaped = false;
  // Tracks the last significant token outside strings:
  // 'open' ({ or [), 'comma' (,), 'colon' (:), 'value' (completed value or key)
  let lastToken: 'none' | 'open' | 'comma' | 'colon' | 'value' = 'none';

  const peekNextNonWs = (from: number): string => {
    for (let j = from; j < s.length; j++) {
      const c = s[j];
      if (c !== ' ' && c !== '\t' && c !== '\n' && c !== '\r') return c;
    }
    return '';
  };

  let i = 0;
  while (i < s.length) {
    const ch = s[i];

    if (inString) {
      if (escaped) {
        out.push(ch);
        escaped = false;
        i++;
        continue;
      }
      if (ch === '\\') {
        out.push(ch);
        escaped = true;
        i++;
        continue;
      }
      if (ch === '"') {
        out.push('"');
        inString = false;
        lastToken = 'value';
        i++;
        continue;
      }
      if (ch === '\n') {
        out.push('\\n');
        i++;
        continue;
      }
      if (ch === '\r') {
        i++;
        continue;
      }
      if (ch === '\t') {
        out.push('\\t');
        i++;
        continue;
      }
      out.push(ch);
      i++;
      continue;
    }

    // Outside string
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      out.push(ch);
      i++;
      continue;
    }

    if (ch === ',') {
      const next = peekNextNonWs(i + 1);
      if (next === '}' || next === ']' || next === '') {
        // Drop trailing comma
        i++;
        continue;
      }
      out.push(',');
      lastToken = 'comma';
      i++;
      continue;
    }

    if (ch === ':') {
      out.push(':');
      lastToken = 'colon';
      i++;
      continue;
    }

    if (ch === '}' || ch === ']') {
      out.push(ch);
      if (stack.length > 0) stack.pop();
      lastToken = 'value';
      i++;
      continue;
    }

    // Starting a new value or container or key
    if (lastToken === 'value') {
      out.push(',');
    }

    if (ch === '{' || ch === '[') {
      out.push(ch);
      stack.push(ch);
      lastToken = 'open';
      i++;
      continue;
    }

    if (ch === '"') {
      out.push('"');
      inString = true;
      escaped = false;
      i++;
      continue;
    }

    // Numbers, booleans, null (read contiguous token)
    const start = i;
    while (i < s.length && !/[\s,:\[\]{}"]/.test(s[i])) {
      i++;
    }
    out.push(s.slice(start, i));
    lastToken = 'value';
  }

  if (inString) {
    if (escaped && out.length > 0) out.pop();
    out.push('"');
  }

  while (stack.length > 0) {
    const open = stack.pop();
    out.push(open === '{' ? '}' : ']');
  }

  return out.join('');
}

function sliceJsonCandidate(raw: string): string {
  const trimmed = raw.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) return fence[1].trim();

  const start = trimmed.indexOf('{');
  if (start < 0) return trimmed;

  // Walk from first '{' tracking brace depth outside strings so we never
  // slice off an incomplete truncated object tail at an inner '}'.
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (!inStr) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return trimmed.slice(start, i + 1);
        }
      }
    }
  }

  return trimmed.slice(start);
}

export function parseAiJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('AI returned empty output');

  const candidate = sliceJsonCandidate(trimmed);

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to deterministic repair
  }

  const repaired = repairJsonText(candidate);
  try {
    const parsed = JSON.parse(repaired);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    throw new Error('Parsed AI output was not a JSON object');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const posMatch = msg.match(/position\s+(\d+)/i);
    let snippet = candidate.slice(0, 240);
    if (posMatch) {
      const pos = Number(posMatch[1]);
      const lo = Math.max(0, pos - 120);
      const hi = Math.min(repaired.length, pos + 120);
      snippet = repaired.slice(lo, hi);
    }
    throw new Error(`Invalid AI JSON (${msg}). Near error: ${snippet}`);
  }
}
