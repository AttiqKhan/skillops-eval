import { referencedFiles, skillSystemPrompt, triggerSystemPrompt, NO_SKILL_SYSTEM } from "./skill.js";
import { runAssertion } from "./assertions.js";

const QUOTA = /per day|quota|RESOURCE_EXHAUSTED|insufficient_quota|credit balance|billing/i;

/**
 * Wrap a provider so that once it reports an exhausted quota, later calls fail
 * at once instead of waiting through retries. Share one guard per provider
 * across skills.
 */
export function guardProvider(provider) {
  let tripped = null;
  return {
    id: provider.id,
    async complete(req) {
      if (tripped) throw new Error(`not run, quota exhausted earlier: ${tripped}`);
      try {
        return await provider.complete(req);
      } catch (err) {
        if (QUOTA.test(err.message)) tripped = err.message.slice(0, 200);
        throw err;
      }
    },
  };
}

const short = (msg) => String(msg).replace(/\s+/g, " ").slice(0, 200);

/** Run async tasks with a concurrency limit, preserving order. */
export async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Evaluate one skill on one model.
 * variants: { head: skill, base?: skill|null, none?: true }
 * Returns per-variant pass rates, per-case detail and trigger accuracy.
 */
export async function evaluateSkill({ entry, provider, judge, variants, trials, concurrency, allSkills, baseReferences, log = () => {} }) {
  const usage = { input: 0, output: 0, calls: 0, errors: 0 };
  const call = async (p, req) => {
    usage.calls += 1;
    try {
      const res = await p.complete(req);
      usage.input += res.usage?.input ?? 0;
      usage.output += res.usage?.output ?? 0;
      return res;
    } catch (err) {
      usage.errors += 1;
      throw err;
    }
  };
  const trackedJudge = judge && { complete: (req) => call(judge, req) };

  const systems = {};
  systems.head = skillSystemPrompt(variants.head, referencedFiles(entry.dir, variants.head.body));
  if (variants.base) systems.base = skillSystemPrompt(variants.base, baseReferences ?? []);
  if (variants.none) systems.none = NO_SKILL_SYSTEM;

  const jobs = [];
  for (const variant of Object.keys(systems)) {
    entry.suite.cases.forEach((c, ci) => {
      const n = c.trials ?? trials ?? entry.suite.defaults.trials ?? 3;
      for (let t = 0; t < n; t++) jobs.push({ variant, ci, t });
    });
  }

  const outcomes = await pool(jobs, concurrency, async (job) => {
    const c = entry.suite.cases[job.ci];
    try {
      const res = await call(provider, { system: systems[job.variant], prompt: c.prompt });
      if (res.refused) return { ...job, pass: false, failures: ["model refused"], output: "" };
      const failures = [];
      for (const a of c.assert) {
        const r = await runAssertion(res.text, a, { judge: trackedJudge, prompt: c.prompt });
        if (!r.pass) failures.push(r.reason);
      }
      return { ...job, pass: failures.length === 0, failures, output: res.text };
    } catch (err) {
      log(`  ${job.variant} "${c.name}" trial ${job.t + 1}: error: ${short(err.message)}`);
      return { ...job, pass: false, failures: [], errorMessage: short(err.message), output: "", error: true };
    }
  });
  log(`  ${outcomes.filter((o) => o.pass).length}/${outcomes.length} case trials passed`);

  const result = { model: provider.id, variants: {}, usage };
  for (const variant of Object.keys(systems)) {
    const cases = entry.suite.cases.map((c, ci) => {
      const runs = outcomes.filter((o) => o.variant === variant && o.ci === ci);
      const passes = runs.filter((o) => o.pass).length;
      const firstFail = runs.find((o) => !o.pass && !o.error);
      return {
        name: c.name,
        passes,
        trials: runs.length,
        errors: runs.filter((o) => o.error).length,
        failures: [...new Set(runs.flatMap((o) => o.failures))].slice(0, 5),
        sample: (firstFail ?? runs[0])?.output?.slice(0, 1500) ?? "",
      };
    });
    // Trials that hit an API error say nothing about the skill, so they are
    // left out of the pass rate and reported separately.
    const graded = cases.reduce((s, c) => s + c.trials - c.errors, 0);
    const totalPasses = cases.reduce((s, c) => s + c.passes, 0);
    const errored = outcomes.filter((o) => o.variant === variant && o.error);
    result.variants[variant] = {
      passRate: graded ? totalPasses / graded : null,
      cases,
      trials: cases.reduce((s, c) => s + c.trials, 0),
      errors: errored.length,
      firstError: errored[0]?.errorMessage ?? null,
    };
  }

  if (entry.suite.triggers.length) {
    result.trigger = {};
    const triggerVariants = { head: variants.head };
    if (variants.base) triggerVariants.base = variants.base;
    for (const [variant, skill] of Object.entries(triggerVariants)) {
      const others = allSkills.filter((s) => s.name !== skill.name);
      const system = triggerSystemPrompt([skill, ...others]);
      const runs = await pool(entry.suite.triggers, concurrency, async (tc) => {
        try {
          const res = await call(provider, { system, prompt: tc.prompt });
          const picked = res.text.trim().split(/\s+/)[0]?.replace(/[`"'.]/g, "") ?? "";
          const fired = picked.toLowerCase() === skill.name.toLowerCase();
          return { prompt: tc.prompt, expect: tc.expect, fired, correct: fired === tc.expect, picked };
        } catch (err) {
          return { prompt: tc.prompt, expect: tc.expect, fired: false, correct: false, error: short(err.message) };
        }
      });
      const graded = runs.filter((r) => !r.error);
      const correct = graded.filter((r) => r.correct).length;
      result.trigger[variant] = {
        accuracy: graded.length ? correct / graded.length : null,
        correct,
        total: graded.length,
        errors: runs.length - graded.length,
        runs,
      };
    }
  }
  return result;
}

/** Decide pass/fail for one skill x model result. */
export function verdict(result, { minPassRate, maxRegression }) {
  const head = result.variants.head?.passRate;
  const base = result.variants.base?.passRate;
  const none = result.variants.none?.passRate;
  const problems = [];
  const warnings = [];
  const h = result.variants.head;
  if (h && h.trials > 0 && h.passRate == null) problems.push(`could not evaluate: every call failed (${h.firstError})`);
  for (const [name, v] of Object.entries(result.variants)) {
    if (v.errors && v.passRate != null)
      warnings.push(`${v.errors} of ${v.trials} ${name} trials hit API errors and were left out (${v.firstError})`);
  }
  for (const [name, t] of Object.entries(result.trigger ?? {})) {
    if (t.errors) warnings.push(`${t.errors} ${name} trigger prompts hit API errors and were left out`);
  }
  if (head != null && head < minPassRate)
    problems.push(`pass rate ${pct(head)} is below the minimum ${pct(minPassRate)}`);
  if (head != null && base != null && base - head > maxRegression)
    problems.push(`regressed from ${pct(base)} to ${pct(head)} vs the base branch`);
  const th = result.trigger?.head?.accuracy;
  const tb = result.trigger?.base?.accuracy;
  if (th != null && tb != null && tb - th > maxRegression)
    problems.push(`trigger accuracy regressed from ${pct(tb)} to ${pct(th)}`);
  return {
    ok: problems.length === 0,
    problems,
    warnings,
    lift: head != null && none != null ? head - none : null,
    delta: head != null && base != null ? head - base : null,
  };
}

export const pct = (x) => (x == null ? "n/a" : `${Math.round(x * 100)}%`);

