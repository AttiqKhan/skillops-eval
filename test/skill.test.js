import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSkill, referencedFiles, skillSystemPrompt, triggerSystemPrompt } from "../src/skill.js";
import { parseModelSpec, createProvider } from "../src/providers/index.js";

test("parses frontmatter", () => {
  const s = parseSkill("---\nname: demo\ndescription: Does things.\n---\n# Body\nText", "fallback");
  assert.equal(s.name, "demo");
  assert.equal(s.description, "Does things.");
  assert.equal(s.body, "# Body\nText");
  assert.equal(parseSkill("no frontmatter", "fb").name, "fb");
});

test("loads files the body references, not others", () => {
  const files = { "references/a.md": "A", "scripts/run.py": "print(1)" };
  const refs = referencedFiles("/x", "See `references/a.md` and [run](scripts/run.py) and ../secret.md", (p) => files[p] ?? null);
  assert.deepEqual(refs.map((r) => r.path), ["references/a.md", "scripts/run.py"]);
});

test("system prompts include what they should", () => {
  const skill = { name: "demo", description: "d", body: "Do X." };
  const sys = skillSystemPrompt(skill, [{ path: "r.md", content: "R" }]);
  assert.match(sys, /<skill name="demo">/);
  assert.match(sys, /Do X\./);
  assert.match(sys, /<file path="r.md">/);
  const trig = triggerSystemPrompt([skill, { name: "other", description: "o" }]);
  assert.match(trig, /- demo: d/);
  assert.match(trig, /- other: o/);
});

test("model specs and missing keys", () => {
  assert.deepEqual(parseModelSpec("anthropic/claude-opus-5-5"), { provider: "anthropic", model: "claude-opus-5-5" });
  assert.deepEqual(parseModelSpec("gemini/x"), { provider: "google", model: "x" });
  assert.throws(() => parseModelSpec("claude-opus-5-5"), /provider\/model/);
  assert.match(createProvider("anthropic/claude-opus-5-5", {}).skipped, /ANTHROPIC_API_KEY/);
  assert.ok(createProvider("anthropic/claude-opus-5-5", { ANTHROPIC_API_KEY: "k" }).provider);
  assert.ok(createProvider("mock/echo", {}).provider);
  assert.throws(() => createProvider("acme/x", {}), /Unknown provider/);
});
