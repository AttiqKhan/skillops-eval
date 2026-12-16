import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateSkill, verdict, pool, guardProvider } from "../src/runner.js";

const entry = (cases, triggers = []) => ({ dir: "/nonexistent", suite: { cases, triggers, defaults: {} } });
const skill = { name: "demo", description: "Formats greetings.", body: "Always start with HELLO." };

// Fake model: says HELLO only when the skill text is in the system prompt.
const fake = {
  id: "fake/model",
  async complete({ system }) {
    if (system.includes("reply with ONLY the name")) return { text: "demo", usage: { input: 1, output: 1 } };
    return { text: system.includes("Always start with HELLO") ? "HELLO there" : "hi there", usage: { input: 2, output: 3 } };
  },
};

test("pool keeps order and respects the limit", async () => {
  let live = 0, peak = 0;
  const out = await pool([1, 2, 3, 4, 5], 2, async (x) => {
    live++; peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, 5));
    live--;
    return x * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10]);
  assert.ok(peak <= 2);
});

test("measures head, base and no-skill variants", async () => {
  const cases = [{ name: "greets", prompt: "greet me", assert: [{ type: "starts-with", value: "HELLO" }] }];
  const base = { ...skill, body: "Start however you like." };
  const res = await evaluateSkill({
    entry: entry(cases, [{ prompt: "greet", expect: true }, { prompt: "sql", expect: false }]),
    provider: fake, judge: null, variants: { head: skill, base, none: true },
    trials: 2, concurrency: 3, allSkills: [skill],
  });
  assert.equal(res.variants.head.passRate, 1);
  assert.equal(res.variants.base.passRate, 0);
  assert.equal(res.variants.none.passRate, 0);
  assert.equal(res.trigger.head.correct, 1);
  assert.equal(res.usage.calls, 6 + 4);
  const v = verdict(res, { minPassRate: 0.8, maxRegression: 0.1 });
  assert.equal(v.ok, true);
  assert.equal(v.lift, 1);
});

test("flags a regression against base", async () => {
  const cases = [{ name: "greets", prompt: "greet me", assert: [{ type: "starts-with", value: "HELLO" }] }];
  const head = { ...skill, body: "Be casual." };
  const res = await evaluateSkill({
    entry: entry(cases), provider: fake, judge: null, variants: { head, base: skill },
    trials: 1, concurrency: 1, allSkills: [head],
  });
  const v = verdict(res, { minPassRate: 0, maxRegression: 0.1 });
  assert.equal(v.ok, false);
  assert.match(v.problems[0], /regressed from 100% to 0%/);
});

test("refusals fail a trial; API errors are left out of the pass rate", async () => {
  const cases = [{ name: "c", prompt: "p", assert: [{ type: "contains", value: "a" }] }];
  const refuser = { id: "x/z", complete: async () => ({ text: "", refused: true }) };
  let res = await evaluateSkill({ entry: entry(cases), provider: refuser, judge: null, variants: { head: skill }, trials: 1, concurrency: 1, allSkills: [] });
  assert.equal(res.variants.head.passRate, 0);
  assert.match(res.variants.head.cases[0].failures[0], /refused/);

  const broken = { id: "x/y", complete: async () => { throw new Error("boom"); } };
  res = await evaluateSkill({ entry: entry(cases), provider: broken, judge: null, variants: { head: skill }, trials: 2, concurrency: 1, allSkills: [] });
  assert.equal(res.variants.head.passRate, null);
  assert.equal(res.variants.head.errors, 2);
  assert.equal(res.usage.errors, 2);
  const v = verdict(res, { minPassRate: 0.8, maxRegression: 0.1 });
  assert.equal(v.ok, false);
  assert.match(v.problems[0], /could not evaluate.*boom/);

  let n = 0;
  const flaky = { id: "x/f", complete: async () => { if (n++ === 0) throw new Error("timeout"); return { text: "a" }; } };
  res = await evaluateSkill({ entry: entry(cases), provider: flaky, judge: null, variants: { head: skill }, trials: 3, concurrency: 1, allSkills: [] });
  assert.equal(res.variants.head.passRate, 1);
  const v2 = verdict(res, { minPassRate: 0.8, maxRegression: 0.1 });
  assert.equal(v2.ok, true);
  assert.match(v2.warnings[0], /1 of 3 head trials hit API errors/);
});

test("guardProvider stops calling after a quota error", async () => {
  let calls = 0;
  const p = guardProvider({ id: "x/q", complete: async () => { calls++; throw new Error("429 limit: 20 requests per day"); } });
  await assert.rejects(p.complete({}), /per day/);
  await assert.rejects(p.complete({}), /quota exhausted earlier/);
  assert.equal(calls, 1);
});
