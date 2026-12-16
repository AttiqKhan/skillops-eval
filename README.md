# SkillOps Eval

[![CI](https://github.com/AttiqKhan/skillops-eval/actions/workflows/ci.yml/badge.svg)](https://github.com/AttiqKhan/skillops-eval/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/AttiqKhan/skillops-eval)](https://github.com/AttiqKhan/skillops-eval/releases)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**CI for Agent Skills.** A GitHub Action and CLI that runs golden-task evals on your `SKILL.md` files across Claude, OpenAI and Gemini models, and fails the pull request when a skill change makes things worse.

It is not another skills registry. It sits on top of wherever your skills already live (`.claude/skills`, `.codex/skills`, `.github/skills`, a monorepo folder, a dedicated skills repo, or a checkout of a registry) and tells you whether each skill actually works.

## Does your skill actually help?

We ran six widely installed third-party skills with and without the skill loaded (Gemini 3.5 Flash-Lite, three runs, 16 Dec 2026):

| Skill | From | With skill | Without skill | Lift |
|---|---|---|---|---|
| `caveman` | JuliusBrussee/caveman | 100% | 0% | +100 pts |
| `tdd` | mattpocock/skills | 100% | 17% | +83 pts |
| `systematic-debugging` | obra/superpowers | 100% | 17% | +83 pts |
| `xlsx` | anthropics/skills | 83% | 0% | +83 pts |
| `gh-fix-ci` | openai/skills | 50% | 0% | +50 pts |
| `pdf` | anthropics/skills | 83% | 50% | +33 pts |

Every skill helped, but not equally: half of `gh-fix-ci`'s instructions didn't land on a small model, and Flash-Lite already did part of the `pdf` skill's job on its own. That is what this tool is for. Per-case results, what each eval checks, and sources are in [`showcase/`](showcase/README.md).

## Why

Skills are prompts that ship to every agent on your team. A one-line edit to a `SKILL.md` can quietly break the output format, stop the skill from loading, or make a cheaper model ignore it. SkillOps Eval catches that before merge:

- **Golden tasks.** Write a few prompts with checks (`regex`, `contains`, `json`, `llm-rubric`, ...) next to each skill.
- **Base vs head.** On a pull request, every changed skill runs twice: the version on the base branch and the version in the PR. You see the pass rate move, and the check fails if it drops more than you allow.
- **Lift vs no skill.** Optionally run each task with no skill loaded, so you know the skill actually helps.
- **Trigger tests.** Check that the skill's `description` makes a model pick it for the right requests and not for the wrong ones.
- **Many models.** Run the same suite on several models at once (`anthropic/…`, `openai/…`, `google/…`, or any OpenAI-compatible endpoint).
- **One PR comment.** Results are posted as a single comment that updates on each push, plus the job summary and a JSON file.

## Try it in 30 seconds (no API key)

```bash
git clone https://github.com/AttiqKhan/skillops-eval && cd skillops-eval
node dist/index.js --path examples --models mock/skill-follower --no-skill --trials 1
```

The mock model follows whatever skill it is given, so you can see the report format offline. Swap in a real model and key when you're ready:

```bash
GEMINI_API_KEY=... node dist/index.js --path showcase/skills \
  --models google/gemini-3.5-flash-lite --no-skill --trials 1 --min-pass-rate 0
```

## Quick start

1. Add an `evals.yaml` next to a skill:

```
.claude/skills/commit-message/
├── SKILL.md
├── evals.yaml
└── fixtures/expiry.diff
```

```yaml
# evals.yaml
defaults:
  trials: 3

cases:
  - name: bug fix diff gets a fix(auth) subject
    prompt: Write a commit message for this diff.
    files: [fixtures/expiry.diff]     # appended to the prompt
    assert:
      - type: regex
        value: '^fix\(auth\): \S.{0,60}$'
        flags: m
      - type: not-contains
        value: "```"
      - type: llm-rubric
        value: The body explains why the change was needed.

triggers:
  - prompt: Can you write the commit message for my staged changes?
    expect: true
  - prompt: Explain what git rebase does
    expect: false
```

2. Add the workflow (`.github/workflows/skill-evals.yml`):

```yaml
name: Skill evals
on:
  pull_request:
    paths: ["**/SKILL.md", "**/evals.yaml", "**/evals/**", "**/references/**"]

permissions:
  contents: read
  pull-requests: write

jobs:
  eval:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: AttiqKhan/skillops-eval@v0
        with:
          path: .claude/skills
          models: |
            anthropic/claude-opus-5-5
            anthropic/claude-haiku-5-5
          anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
          compare-no-skill: "true"
```

3. Open a pull request that touches the skill. The comment looks like this (illustrative numbers):

| | Skill | Model | Pass rate | vs base | Lift vs no skill | Trigger accuracy |
|---|---|---|---|---|---|---|
| ❌ | `commit-message` | `anthropic/claude-haiku-5-5` | 33% | 100% → 33% (-67 pts) | +33 pts | 4/4 (base 4/4) |
| ✅ | `commit-message` | `anthropic/claude-opus-5-5` | 100% | 100% → 100% (+0 pts) | +67 pts | 4/4 (base 4/4) |

A full example lives in [`examples/skills`](examples/skills), and a ready workflow in [`docs/example-workflow.yml`](docs/example-workflow.yml).

## How it works

For every skill folder that has evals, and for every model:

| Variant | System prompt | When |
|---|---|---|
| **head** | The skill as it is in this commit, plus any files the body links to (for example `references/style.md`) | Always |
| **base** | The skill as it is on the PR's base branch | Pull requests, when `SKILL.md` changed |
| **none** | No skill | `compare-no-skill: true` |

Each case runs `trials` times per variant. A trial passes when every assertion passes, and the pass rate is passed trials over graded trials. Trials that hit an API error (rate limit, timeout) are left out and shown as warnings; if every call fails, the check fails as "could not evaluate". A skill/model check fails when:

- the head pass rate is below `min-pass-rate` (default 0.8), or
- the head pass rate is more than `max-regression` (default 0.15) below base, or
- trigger accuracy dropped more than `max-regression` below base.

**Trigger tests** show the model every skill in `path` by name and description only, the way an agent decides what to load, and ask which one it would use for the prompt. `expect: true` means it should pick this skill, `expect: false` means it should not.

The skill is loaded as a system prompt. This measures what the instructions do to a model's output; it does not run a full agent with tools, so a skill that depends on running its scripts is only partly covered today.

## Eval file format

Put cases in `evals.yaml` (or `evals.yml`, `evals.json`, or any YAML/JSON files in an `evals/` folder) inside the skill folder.

| Field | Meaning |
|---|---|
| `defaults.trials` | Trials per case for this skill, used when the Action's `trials` is empty |
| `cases[].name` | Label shown in reports |
| `cases[].prompt` | The user message |
| `cases[].files` | Files in the skill folder appended to the prompt |
| `cases[].trials` | Trials for this case only |
| `cases[].assert` | List of assertions, all must pass |
| `triggers[].prompt` / `expect` | Trigger test, `expect: true` or `false` |

### Assertions

| Type | Passes when |
|---|---|
| `contains` / `icontains` | Output contains every value (list or single), case-sensitive / not |
| `not-contains` / `not-icontains` | Output contains none of the values |
| `contains-any` | Output contains at least one value |
| `equals` | Output equals the value (whitespace trimmed) |
| `starts-with` | Output starts with the value |
| `regex` / `not-regex` | JavaScript regex matches / doesn't. Optional `flags`, e.g. `m`, `i` |
| `max-length` / `min-length` | Character count limit |
| `max-lines` | Line count limit |
| `json` | Output is valid JSON (a ```json fence is fine) |
| `json-keys` | Output is a JSON object with all the listed keys |
| `llm-rubric` | The judge model says the output meets the rubric text |

## Action inputs

| Input | Default | |
|---|---|---|
| `path` | `.` | Folder searched (recursively) for `SKILL.md` |
| `models` | `anthropic/claude-opus-5-5` | Comma- or newline-separated `provider/model` list |
| `judge-model` | first model | Grades `llm-rubric` |
| `trials` | eval file, else `3` | Runs per case per variant; overrides `defaults.trials` |
| `min-pass-rate` | `0.8` | Fail below this |
| `max-regression` | `0.15` | Fail when the drop vs base is larger |
| `compare-base` | `true` | Run the base branch version on PRs |
| `compare-no-skill` | `false` | Also run with no skill |
| `only-changed` | `true` | On PRs, only skills whose folder changed |
| `concurrency` | `4` | Parallel model calls |
| `effort` | model default | Claude effort level |
| `anthropic-api-key`, `openai-api-key`, `gemini-api-key` | | Keys per provider; models without a key are skipped with a note |
| `openai-base-url` | | Any OpenAI-compatible endpoint (OpenRouter, vLLM, a gateway) |
| `comment` | `true` | Post/update the PR comment |
| `comment-id` | | Separate comment per step, when a workflow runs the Action more than once |
| `fail-on-missing-keys` | `false` | Fail instead of warn when no model could run |

Outputs: `passed`, `failed`, `results-file`.

**Fork pull requests** don't receive repository secrets, so models are skipped with a warning instead of failing the check. Set `fail-on-missing-keys: true` if you want those to fail.

**Cost.** Calls per skill per model ≈ cases × trials × variants, plus one judge call per `llm-rubric` trial and one call per trigger prompt per variant. The comment footer reports total calls and tokens. Keep `only-changed: true` on PRs and use a small model as `judge-model` to keep it cheap.

**Refusals** count as a failed trial. The Action does not enable server-side model fallbacks, so the numbers always describe the model you named.

## CLI

Run it from any repo with Node 20 or later, straight from GitHub:

```bash
npx github:AttiqKhan/skillops-eval --path .claude/skills --models anthropic/claude-opus-5-5 --no-skill
npx github:AttiqKhan/skillops-eval --path skills --base origin/main --only-changed
```

Set `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY` as needed. Add `--help` for all flags. The exit code is 1 when a check fails.

## Development

```bash
npm ci
npm test          # unit tests, no network
npm run demo      # runs the examples on the offline mock model
npm run build     # bundles to dist/index.js (commit it; the Action runs from dist/)
```

Releases: bump `version` in `package.json` and merge to main. The Release workflow tags `vX.Y.Z`, publishes the GitHub release and moves the major tag (`v0`).

Live evals: add a `GEMINI_API_KEY` repository secret and the Live evals workflow runs the examples on Gemini when skills or the runner change (about 14 calls, inside the free tier).

## Roadmap

- Agent-mode runs (tools, file system, running a skill's scripts) for skills that do more than instruct
- Cached base results so unchanged cases aren't re-run
- Cost estimates per run
- Hosted dashboard with history, quality scores and usage analytics across a team's skills (SkillOps Cloud)

## License

Apache-2.0
