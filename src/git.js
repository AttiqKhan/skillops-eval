import { execFileSync } from "node:child_process";
import path from "node:path";

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

/** Make sure origin/<base> exists locally (actions/checkout fetches one commit by default). */
export function ensureBaseRef(base, cwd = process.cwd()) {
  const ref = `origin/${base}`;
  try {
    git(["rev-parse", "--verify", ref], cwd);
  } catch {
    try {
      git(["fetch", "--no-tags", "--depth=50", "origin", `+refs/heads/${base}:refs/remotes/${ref}`], cwd);
    } catch {
      return null;
    }
  }
  return ref;
}

/** Content of a file at ref, or null if it does not exist there. */
export function showAtRef(ref, file, cwd = process.cwd()) {
  const repoRoot = git(["rev-parse", "--show-toplevel"], cwd).trim();
  const rel = path.relative(repoRoot, path.resolve(file)).split(path.sep).join("/");
  try {
    return git(["show", `${ref}:${rel}`], repoRoot);
  } catch {
    return null;
  }
}

/** Files changed between ref and HEAD (paths relative to the repo root, made absolute). */
export function changedFiles(ref, cwd = process.cwd()) {
  const repoRoot = git(["rev-parse", "--show-toplevel"], cwd).trim();
  let out;
  try {
    out = git(["diff", "--name-only", `${ref}...HEAD`], repoRoot);
  } catch {
    out = git(["diff", "--name-only", ref, "HEAD"], repoRoot);
  }
  return out
    .split("\n")
    .filter(Boolean)
    .map((f) => path.join(repoRoot, f));
}
