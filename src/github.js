import fs from "node:fs";
import { commentMarker } from "./report.js";

/** Create or update the single SkillOps comment on the pull request. */
export async function upsertPrComment({ token, repo, prNumber, body, id = "", createIfMissing = true, apiUrl = "https://api.github.com" }) {
  const marker = commentMarker(id);
  const headers = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "content-type": "application/json",
  };
  let existing = null;
  for (let page = 1; page <= 10 && !existing; page++) {
    const res = await fetch(`${apiUrl}/repos/${repo}/issues/${prNumber}/comments?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`listing PR comments failed: ${res.status} ${await res.text()}`);
    const list = await res.json();
    existing = list.find((c) => c.body?.split("\n")[0].trim() === marker);
    if (list.length < 100) break;
  }
  if (!existing && !createIfMissing) return;
  const url = existing
    ? `${apiUrl}/repos/${repo}/issues/comments/${existing.id}`
    : `${apiUrl}/repos/${repo}/issues/${prNumber}/comments`;
  const res = await fetch(url, { method: existing ? "PATCH" : "POST", headers, body: JSON.stringify({ body }) });
  if (!res.ok) throw new Error(`writing PR comment failed: ${res.status} ${await res.text()}`);
}

/** Pull request number from the event payload, if this run is for a PR. */
export function prNumberFromEvent(env = process.env) {
  const p = env.GITHUB_EVENT_PATH;
  if (!p || !fs.existsSync(p)) return null;
  const ev = JSON.parse(fs.readFileSync(p, "utf8"));
  return ev.pull_request?.number ?? null;
}

export function setOutput(name, value, env = process.env) {
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `${name}<<__SKILLOPS__\n${value}\n__SKILLOPS__\n`);
}

export function appendSummary(markdown, env = process.env) {
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, markdown + "\n");
}
