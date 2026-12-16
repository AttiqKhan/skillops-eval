import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { parseSkill } from "./skill.js";
import { validateAssertion } from "./assertions.js";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".venv", "__pycache__"]);
const EVAL_FILES = ["evals.yaml", "evals.yml", "evals.json"];

/** Find every SKILL.md under root (any depth). */
export function findSkillFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
      } else if (entry.name === "SKILL.md") {
        out.push(path.join(dir, entry.name));
      }
    }
  };
  walk(root);
  return out.sort();
}

/** Eval file paths for a skill folder: evals.yaml, or every file in evals/. */
export function findEvalFiles(skillDir) {
  const files = EVAL_FILES.map((f) => path.join(skillDir, f)).filter((f) => fs.existsSync(f));
  const evalDir = path.join(skillDir, "evals");
  if (fs.existsSync(evalDir) && fs.statSync(evalDir).isDirectory()) {
    for (const f of fs.readdirSync(evalDir).sort()) {
      if (/\.(ya?ml|json)$/.test(f)) files.push(path.join(evalDir, f));
    }
  }
  return files;
}

/** Load and validate the eval suite for one skill folder. */
export function loadSuite(skillDir) {
  const files = findEvalFiles(skillDir);
  const suite = { cases: [], triggers: [], defaults: {} };
  for (const file of files) {
    const doc = YAML.parse(fs.readFileSync(file, "utf8")) ?? {};
    const rel = path.relative(process.cwd(), file);
    Object.assign(suite.defaults, doc.defaults ?? {});
    (doc.cases ?? []).forEach((c, i) => suite.cases.push(normalizeCase(c, `${rel} cases[${i}]`, skillDir)));
    (doc.triggers ?? []).forEach((t, i) => suite.triggers.push(normalizeTrigger(t, `${rel} triggers[${i}]`)));
  }
  suite.files = files;
  return suite;
}

function normalizeCase(c, where, skillDir) {
  if (!c || typeof c.prompt !== "string" || !c.prompt.trim()) throw new Error(`${where}: needs a "prompt"`);
  const asserts = c.assert ?? c.assertions ?? [];
  if (!Array.isArray(asserts) || asserts.length === 0) throw new Error(`${where}: needs at least one "assert"`);
  asserts.forEach((a, j) => validateAssertion(a, `${where} assert[${j}]`));
  let prompt = c.prompt;
  for (const f of c.files ?? []) {
    const p = path.resolve(skillDir, f);
    if (!p.startsWith(path.resolve(skillDir))) throw new Error(`${where}: file ${f} is outside the skill folder`);
    prompt += `\n\n<file path="${f}">\n${fs.readFileSync(p, "utf8")}\n</file>`;
  }
  return { name: String(c.name ?? c.prompt.slice(0, 60)), prompt, assert: asserts, trials: c.trials };
}

function normalizeTrigger(t, where) {
  if (!t || typeof t.prompt !== "string") throw new Error(`${where}: needs a "prompt"`);
  if (typeof t.expect !== "boolean") throw new Error(`${where}: "expect" must be true or false`);
  return { prompt: t.prompt, expect: t.expect };
}

/** Discover skills under root and pair each with its suite. */
export function discover(root) {
  return findSkillFiles(root).map((file) => {
    const dir = path.dirname(file);
    const skill = parseSkill(fs.readFileSync(file, "utf8"), path.basename(dir));
    return { file, dir, skill, suite: loadSuite(dir) };
  });
}
