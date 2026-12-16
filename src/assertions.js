/**
 * Assertion types for eval cases. Each returns { pass, reason }.
 * Deterministic checks run locally; `llm-rubric` asks a judge model.
 */

const toArray = (v) => (Array.isArray(v) ? v : [v]);

function regexFrom(a) {
  return new RegExp(a.value, a.flags ?? "");
}

const checks = {
  contains: (out, a) => toArray(a.value).every((v) => out.includes(String(v))),
  icontains: (out, a) =>
    toArray(a.value).every((v) => out.toLowerCase().includes(String(v).toLowerCase())),
  "not-contains": (out, a) => toArray(a.value).every((v) => !out.includes(String(v))),
  "not-icontains": (out, a) =>
    toArray(a.value).every((v) => !out.toLowerCase().includes(String(v).toLowerCase())),
  "contains-any": (out, a) => toArray(a.value).some((v) => out.includes(String(v))),
  equals: (out, a) => out.trim() === String(a.value).trim(),
  "starts-with": (out, a) => out.trimStart().startsWith(String(a.value)),
  regex: (out, a) => regexFrom(a).test(out),
  "not-regex": (out, a) => !regexFrom(a).test(out),
  "max-length": (out, a) => out.length <= Number(a.value),
  "min-length": (out, a) => out.length >= Number(a.value),
  "max-lines": (out, a) => out.trim().split(/\r?\n/).length <= Number(a.value),
  json: (out) => parseJsonLoose(out) !== undefined,
  "json-keys": (out, a) => {
    const obj = parseJsonLoose(out);
    return obj != null && typeof obj === "object" && toArray(a.value).every((k) => k in obj);
  },
};

export const ASSERTION_TYPES = [...Object.keys(checks), "llm-rubric"];

/** Accepts bare JSON or JSON inside a ```json fence. */
export function parseJsonLoose(text) {
  const fenced = text.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  const candidate = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    return undefined;
  }
}

export function validateAssertion(a, where) {
  if (!a || typeof a !== "object" || !a.type) throw new Error(`${where}: assertion needs a "type"`);
  if (!ASSERTION_TYPES.includes(a.type))
    throw new Error(`${where}: unknown assertion type "${a.type}". Known: ${ASSERTION_TYPES.join(", ")}`);
  if (a.type !== "json" && a.value === undefined) throw new Error(`${where}: "${a.type}" needs a "value"`);
  if (a.type === "regex" || a.type === "not-regex") regexFrom(a); // throws on a bad pattern
}

const JUDGE_SYSTEM =
  "You grade an AI assistant's response against a rubric. Be strict: pass only if the rubric is fully met. " +
  'Reply with ONLY a JSON object: {"pass": true|false, "reason": "<one sentence>"}';

export async function runAssertion(output, a, { judge, prompt } = {}) {
  if (a.type === "llm-rubric") {
    if (!judge) return { pass: false, reason: "llm-rubric needs a judge model (set judge-model)" };
    const res = await judge.complete({
      system: JUDGE_SYSTEM,
      prompt: `<task>\n${prompt}\n</task>\n<response>\n${output}\n</response>\n<rubric>\n${a.value}\n</rubric>`,
    });
    const verdict = parseJsonLoose(res.text);
    if (!verdict || typeof verdict.pass !== "boolean")
      return { pass: false, reason: `judge gave an unreadable verdict: ${res.text.slice(0, 120)}` };
    return { pass: verdict.pass, reason: verdict.reason ?? "" };
  }
  const pass = checks[a.type](output, a);
  return { pass, reason: pass ? "" : describeFailure(a) };
}

function describeFailure(a) {
  if (a.type === "regex" || a.type === "not-regex") return `${a.type} /${a.value}/${a.flags ?? ""} failed`;
  const v = a.value === undefined ? "" : ` ${JSON.stringify(a.value)}`;
  return `${a.type}${v} failed`;
}
