import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const MAX_REFERENCE_BYTES = 50_000;

/** Parse SKILL.md text into { name, description, body, meta }. */
export function parseSkill(text, fallbackName = "skill") {
  const m = text.match(FRONTMATTER);
  let meta = {};
  let body = text;
  if (m) {
    meta = YAML.parse(m[1]) ?? {};
    body = m[2];
  }
  return {
    name: String(meta.name ?? fallbackName),
    description: String(meta.description ?? "").trim(),
    body: body.trim(),
    meta,
  };
}

/**
 * Files in the skill folder that the body links to by relative path
 * (e.g. `references/style.md`). They are loaded alongside the body, the way an
 * agent would read them after the skill is activated.
 */
export function referencedFiles(skillDir, body, readFile = defaultRead(skillDir)) {
  const seen = new Set();
  const out = [];
  const re = /(?:\]\(|`|\s|^)((?:\.\/)?[\w.-]+(?:\/[\w.-]+)*\.(?:md|txt|json|ya?ml|sql|py|js|ts|sh|csv))(?=[)`\s]|$)/gm;
  for (const match of body.matchAll(re)) {
    const rel = path.posix.normalize(match[1].replace(/^\.\//, ""));
    if (rel.startsWith("..") || rel === "SKILL.md" || seen.has(rel)) continue;
    seen.add(rel);
    const content = readFile(rel);
    if (content != null && content.length <= MAX_REFERENCE_BYTES) out.push({ path: rel, content });
  }
  return out;
}

function defaultRead(skillDir) {
  return (rel) => {
    const p = path.join(skillDir, rel);
    try {
      return fs.statSync(p).isFile() ? fs.readFileSync(p, "utf8") : null;
    } catch {
      return null;
    }
  };
}

/** System prompt that simulates an agent that has activated this skill. */
export function skillSystemPrompt(skill, references = []) {
  const refs = references
    .map((r) => `<file path="${r.path}">\n${r.content}\n</file>`)
    .join("\n");
  return [
    "You are an AI assistant. The following Agent Skill has been activated for this task.",
    "Follow its instructions whenever they apply to the user's request.",
    `<skill name="${skill.name}">`,
    `<description>${skill.description}</description>`,
    skill.body,
    refs ? `<skill_files>\n${refs}\n</skill_files>` : "",
    "</skill>",
  ]
    .filter(Boolean)
    .join("\n");
}

export const NO_SKILL_SYSTEM = "You are an AI assistant.";

/** System prompt for the trigger test: pick a skill from name + description only. */
export function triggerSystemPrompt(skills) {
  const list = skills.map((s) => `- ${s.name}: ${s.description}`).join("\n");
  return [
    "You are an AI assistant with access to these Agent Skills. Each is listed by name and description.",
    "A skill should be loaded only when the user's request clearly falls within its description.",
    list,
    "",
    "Given the user's request, reply with ONLY the name of the single skill you would load, or NONE if no skill fits. No other text.",
  ].join("\n");
}
