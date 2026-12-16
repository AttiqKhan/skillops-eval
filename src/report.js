import { pct } from "./runner.js";

export const commentMarker = (id = "") => (id ? `<!-- skillops-eval:${id} -->` : "<!-- skillops-eval -->");

const signed = (d) => (d == null ? "" : `${d >= 0 ? "+" : ""}${Math.round(d * 100)} pts`);

/** Markdown report for the PR comment and the job summary. */
export function renderMarkdown(run, { id = "" } = {}) {
  const lines = [commentMarker(id), `## SkillOps eval results${id ? ` (${id})` : ""}`, ""];
  const failing = run.rows.filter((r) => !r.verdict.ok);
  lines.push(
    failing.length
      ? `**${failing.length} of ${run.rows.length} skill/model checks failed.**`
      : run.rows.length
        ? `**All ${run.rows.length} skill/model checks passed.**`
        : "**No skills with evals were run.**",
    "",
  );

  if (run.rows.length) {
    const showBase = run.rows.some((r) => r.result.variants.base);
    const showNone = run.rows.some((r) => r.result.variants.none);
    const showTrig = run.rows.some((r) => r.result.trigger);
    const head = ["", "Skill", "Model", "Pass rate"];
    if (showBase) head.push("vs base");
    if (showNone) head.push("Lift vs no skill");
    if (showTrig) head.push("Trigger accuracy");
    lines.push(`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`);
    for (const r of run.rows) {
      const v = r.result.variants;
      const icon = !r.verdict.ok ? "❌" : r.verdict.warnings.length ? "⚠️" : "✅";
      const cells = [icon, `\`${r.skill}\``, `\`${r.result.model}\``, pct(v.head?.passRate)];
      if (showBase) cells.push(v.base ? `${pct(v.base.passRate)} → ${pct(v.head.passRate)} (${signed(r.verdict.delta)})` : "new");
      if (showNone) cells.push(v.none ? signed(r.verdict.lift) : "");
      if (showTrig) {
        const t = r.result.trigger;
        const fmt = (x) => (x.total ? `${x.correct}/${x.total}` : "error");
        cells.push(t ? `${fmt(t.head)}${t.base ? ` (base ${fmt(t.base)})` : ""}` : "");
      }
      lines.push(`| ${cells.join(" | ")} |`);
    }
    lines.push("");
  }

  for (const r of run.rows.filter((r) => !r.verdict.ok || r.verdict.warnings.length)) {
    lines.push(`### ${r.verdict.ok ? "⚠️" : "❌"} \`${r.skill}\` on \`${r.result.model}\``, "");
    for (const p of r.verdict.problems) lines.push(`- ${esc(p)}`);
    for (const w of r.verdict.warnings) lines.push(`- ⚠️ ${esc(w)}`);
    lines.push("");
  }

  const details = run.rows.filter((r) => r.result.variants.head.cases.some((c) => c.passes < c.trials) || r.result.trigger);
  if (details.length) {
    lines.push("<details><summary>Case details</summary>", "");
    for (const r of details) {
      lines.push(`#### \`${r.skill}\` on \`${r.result.model}\``, "");
      lines.push("| Case | Head | " + (r.result.variants.base ? "Base | " : "") + (r.result.variants.none ? "No skill | " : "") + "Why it failed |");
      lines.push("|---|---|" + (r.result.variants.base ? "---|" : "") + (r.result.variants.none ? "---|" : "") + "---|");
      r.result.variants.head.cases.forEach((c, i) => {
        const b = r.result.variants.base?.cases[i];
        const n = r.result.variants.none?.cases[i];
        const score = (x) => (x ? `${x.passes}/${x.trials - x.errors}${x.errors ? ` (+${x.errors} errors)` : ""}` : "");
        const cells = [esc(c.name), score(c)];
        if (r.result.variants.base) cells.push(score(b));
        if (r.result.variants.none) cells.push(score(n));
        cells.push(esc(c.failures.join("; ")));
        lines.push(`| ${cells.join(" | ")} |`);
      });
      const wrong = r.result.trigger?.head.runs.filter((x) => !x.correct && !x.error) ?? [];
      if (wrong.length) {
        lines.push("", "Trigger misses:");
        for (const w of wrong)
          lines.push(`- ${w.expect ? "should load but didn't" : "loaded but shouldn't"}: "${esc(w.prompt)}" (picked \`${esc(w.picked)}\`)`);
      }
      lines.push("");
    }
    lines.push("</details>", "");
  }

  if (run.skipped.length) {
    lines.push("<details><summary>Skipped</summary>", "");
    for (const s of run.skipped) lines.push(`- ${esc(s)}`);
    lines.push("", "</details>", "");
  }
  const u = run.usage;
  lines.push(
    `<sub>${u.calls} model calls${u.errors ? ` (${u.errors} failed)` : ""} · ${u.input.toLocaleString("en-US")} input / ${u.output.toLocaleString("en-US")} output tokens · ` +
      `[skillops-eval](https://github.com/AttiqKhan/skillops-eval)</sub>`,
  );
  return lines.join("\n");
}

function esc(s) {
  return String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ").slice(0, 300);
}

/** Plain console summary for local runs. */
export function renderConsole(run) {
  const out = [];
  for (const r of run.rows) {
    const v = r.result.variants;
    let line = `${r.verdict.ok ? "PASS" : "FAIL"}  ${r.skill}  ${r.result.model}  ${pct(v.head.passRate)}`;
    if (v.base) line += `  (base ${pct(v.base.passRate)})`;
    if (v.none) line += `  (no skill ${pct(v.none.passRate)})`;
    if (r.result.trigger) line += `  trigger ${r.result.trigger.head.correct}/${r.result.trigger.head.total}`;
    out.push(line);
    for (const p of r.verdict.problems) out.push(`      - ${p}`);
    for (const w of r.verdict.warnings) out.push(`      ! ${w}`);
    for (const c of v.head.cases.filter((c) => c.passes < c.trials - c.errors))
      out.push(`      case "${c.name}": ${c.passes}/${c.trials}  ${c.failures.join("; ")}`);
  }
  for (const s of run.skipped) out.push(`SKIP  ${s}`);
  return out.join("\n");
}
