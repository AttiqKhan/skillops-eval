import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { discover } from "./config.js";
import { parseSkill, referencedFiles } from "./skill.js";
import { createProvider } from "./providers/index.js";
import { evaluateSkill, verdict, guardProvider } from "./runner.js";
import { renderMarkdown, renderConsole } from "./report.js";
import { ensureBaseRef, showAtRef, changedFiles } from "./git.js";
import { upsertPrComment, prNumberFromEvent, setOutput, appendSummary } from "./github.js";

const DEFAULTS = {
  path: ".",
  models: "anthropic/claude-opus-5-5",
  judge: "",
  trials: "",
  "min-pass-rate": "0.8",
  "max-regression": "0.15",
  concurrency: "4",
  effort: "",
  base: "",
  "no-skill": "false",
  "only-changed": "false",
  output: "skillops-eval-results.json",
};

const HELP = `skillops-eval: golden-task evals for Agent Skills (SKILL.md)

Usage: skillops-eval [options]

  --path <dir>            Folder to search for SKILL.md files (default ".")
  --models <list>         Comma-separated provider/model list
                          (default anthropic/claude-opus-5-5; also openai/<id>, google/<id>, mock/skill-follower)
  --judge <model>         Model for llm-rubric assertions (default: first model)
  --trials <n>            Runs per case (default: the eval file's defaults.trials, else 3)
  --min-pass-rate <0-1>   Fail below this pass rate (default 0.8)
  --max-regression <0-1>  Fail if pass rate drops more than this vs base (default 0.15)
  --base <ref>            Compare against SKILL.md at this git ref, e.g. origin/main
  --no-skill              Also run each case without the skill to measure lift
  --only-changed          With --base, only evaluate skills whose folder changed
  --concurrency <n>       Parallel model calls (default 4)
  --effort <level>        Claude effort level (low|medium|high|xhigh|max)
  --output <file>         Write full JSON results here
`;

function readOptions(argv, env) {
  if (env.GITHUB_ACTIONS === "true" && env["INPUT_MODELS"] !== undefined) {
    const input = (name) => (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
    for (const [k, envName] of [
      ["anthropic-api-key", "ANTHROPIC_API_KEY"],
      ["openai-api-key", "OPENAI_API_KEY"],
      ["gemini-api-key", "GEMINI_API_KEY"],
      ["openai-base-url", "OPENAI_BASE_URL"],
    ]) {
      if (input(k)) env[envName] = input(k);
    }
    const isPr = Boolean(env.GITHUB_BASE_REF);
    const compareBase = input("compare-base") !== "false";
    return {
      mode: "action",
      path: input("path") || DEFAULTS.path,
      models: input("models") || DEFAULTS.models,
      judge: input("judge-model"),
      trials: input("trials") || DEFAULTS.trials,
      "min-pass-rate": input("min-pass-rate") || DEFAULTS["min-pass-rate"],
      "max-regression": input("max-regression") || DEFAULTS["max-regression"],
      concurrency: input("concurrency") || DEFAULTS.concurrency,
      effort: input("effort"),
      base: isPr && compareBase ? env.GITHUB_BASE_REF : "",
      baseIsBranch: true,
      "no-skill": input("compare-no-skill") === "true",
      "only-changed": isPr && input("only-changed") !== "false",
      output: input("output") || DEFAULTS.output,
      comment: input("comment") !== "false",
      commentId: input("comment-id"),
      token: input("github-token"),
      failOnMissingKeys: input("fail-on-missing-keys") === "true",
    };
  }
  const { values } = parseArgs({
    args: argv,
    options: {
      path: { type: "string" },
      models: { type: "string" },
      judge: { type: "string" },
      trials: { type: "string" },
      "min-pass-rate": { type: "string" },
      "max-regression": { type: "string" },
      concurrency: { type: "string" },
      effort: { type: "string" },
      base: { type: "string" },
      "no-skill": { type: "boolean" },
      "only-changed": { type: "boolean" },
      output: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  return { ...DEFAULTS, ...values, mode: "cli", "no-skill": Boolean(values["no-skill"]), "only-changed": Boolean(values["only-changed"]) };
}

export async function run(argv = process.argv.slice(2), env = process.env) {
  const opts = readOptions(argv, env);
  const root = path.resolve(opts.path);
  const minPassRate = Number(opts["min-pass-rate"]);
  const maxRegression = Number(opts["max-regression"]);
  const trials = opts.trials ? Math.max(1, parseInt(opts.trials, 10)) : undefined;
  const concurrency = Math.max(1, parseInt(opts.concurrency, 10));
  const skipped = [];

  const entries = discover(root);
  const allSkills = entries.map((e) => e.skill);

  let baseRef = null;
  if (opts.base) {
    baseRef = opts.baseIsBranch ? ensureBaseRef(opts.base) : opts.base;
    if (!baseRef) skipped.push(`base comparison: could not fetch ${opts.base}`);
  }
  let changed = null;
  if (baseRef && opts["only-changed"]) changed = changedFiles(baseRef);

  const targets = [];
  for (const e of entries) {
    const rel = path.relative(process.cwd(), e.dir) || ".";
    if (!e.suite.cases.length && !e.suite.triggers.length) {
      skipped.push(`${e.skill.name} (${rel}): no evals.yaml`);
      continue;
    }
    if (changed && !changed.some((f) => f.startsWith(e.dir + path.sep))) {
      skipped.push(`${e.skill.name}: unchanged in this pull request`);
      continue;
    }
    targets.push(e);
  }

  const models = opts.models.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  const providers = [];
  for (const spec of models) {
    const p = createProvider(spec, env, { effort: opts.effort || undefined });
    if (p.provider) providers.push(guardProvider(p.provider));
    else skipped.push(p.skipped);
  }
  let judge = null;
  if (opts.judge) {
    const j = createProvider(opts.judge, env, { effort: opts.effort || undefined });
    judge = j.provider && guardProvider(j.provider);
    if (!judge) skipped.push(`judge ${j.skipped}`);
  } else judge = providers[0] ?? null;

  const rows = [];
  for (const e of targets) {
    let base = null;
    let baseReferences = [];
    if (baseRef) {
      const text = showAtRef(baseRef, e.file);
      if (text != null && text !== fs.readFileSync(e.file, "utf8")) {
        base = parseSkill(text, e.skill.name);
        baseReferences = referencedFiles(e.dir, base.body, (rel) => showAtRef(baseRef, path.join(e.dir, rel)));
      }
    }
    for (const provider of providers) {
      log(opts, `Evaluating ${e.skill.name} on ${provider.id}...`);
      const result = await evaluateSkill({
        entry: e,
        provider,
        judge,
        variants: { head: e.skill, base, none: opts["no-skill"] },
        trials,
        concurrency,
        allSkills,
        baseReferences,
        log: (m) => log(opts, m),
      });
      rows.push({ skill: e.skill.name, dir: path.relative(process.cwd(), e.dir), result, verdict: verdict(result, { minPassRate, maxRegression }) });
    }
  }

  const usage = rows.reduce(
    (u, r) => ({
      input: u.input + r.result.usage.input,
      output: u.output + r.result.usage.output,
      calls: u.calls + r.result.usage.calls,
      errors: u.errors + r.result.usage.errors,
    }),
    { input: 0, output: 0, calls: 0, errors: 0 },
  );
  const runResult = { rows, skipped, usage, baseRef, options: { models, trials, minPassRate, maxRegression } };
  fs.writeFileSync(opts.output, JSON.stringify(runResult, null, 2));

  const failed = rows.filter((r) => !r.verdict.ok).length;
  const missingKeys = providers.length === 0 && targets.length > 0;

  if (opts.mode === "action") {
    const md = renderMarkdown(runResult, { id: opts.commentId });
    appendSummary(md);
    setOutput("results-file", path.resolve(opts.output));
    setOutput("failed", String(failed));
    setOutput("passed", String(rows.length - failed));
    const pr = prNumberFromEvent(env);
    // A PR that touches no evaluated skill gets no comment, unless one exists to update.
    if (opts.comment && pr && opts.token && env.GITHUB_REPOSITORY) {
      try {
        await upsertPrComment({ token: opts.token, repo: env.GITHUB_REPOSITORY, prNumber: pr, body: md, id: opts.commentId, createIfMissing: rows.length > 0, apiUrl: env.GITHUB_API_URL });
      } catch (err) {
        console.log(`::warning::Could not post the PR comment: ${err.message}`);
      }
    }
    if (missingKeys) {
      const msg = "No model could run because no API key was provided (secrets are not passed to pull requests from forks).";
      console.log(`::${opts.failOnMissingKeys ? "error" : "warning"}::${msg}`);
      if (opts.failOnMissingKeys) return 1;
    }
    for (const r of rows.filter((r) => !r.verdict.ok))
      console.log(`::error title=Skill eval failed::${r.skill} on ${r.result.model}: ${r.verdict.problems.join("; ")}`);
  }
  console.log(renderConsole(runResult));
  if (opts.mode === "cli" && missingKeys) return 1;
  return failed ? 1 : 0;
}

function log(opts, msg) {
  console.log(opts.mode === "action" ? msg : `· ${msg}`);
}
