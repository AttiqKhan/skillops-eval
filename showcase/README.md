# Showcase: evals for six popular Agent Skills

These are six widely installed third-party skills, copied unmodified from their upstream repositories, with golden-task evals written by SkillOps. Each case runs once with the skill loaded and once without it, so the lift is what the skill itself adds.

## Results

Gemini 3.5 Flash-Lite (free tier), 16 Dec 2026. Three runs of one trial per case, so six graded trials per skill (four for `caveman`, whose prompts changed after the first run). Same cases, same model, with the skill loaded as the system prompt versus without it.

| Skill | With skill | Without skill | Lift | Trigger accuracy |
|---|---|---|---|---|
| `caveman` | 100% (4/4) | 0% (0/4) | **+100 pts** | 4/4 |
| `tdd` | 100% (6/6) | 17% (1/6) | **+83 pts** | 6/6 |
| `systematic-debugging` | 100% (6/6) | 17% (1/6) | **+83 pts** | 6/6 |
| `xlsx` | 83% (5/6) | 0% (0/6) | **+83 pts** | 6/6 |
| `gh-fix-ci` | 50% (3/6) | 0% (0/6) | **+50 pts** | 6/6 |
| `pdf` | 83% (5/6) | 50% (3/6) | **+33 pts** | 5/5 |

One trigger call for `pdf` hit an API error and was left out.

Per case (passes out of runs, with skill / without):

| Skill | Case | With | Without |
|---|---|---|---|
| `tdd` | asks which seams to test before writing tests | 3/3 | 0/3 |
| `tdd` | first cycle is one failing test and no implementation | 3/3 | 1/3 |
| `systematic-debugging` | investigates before patching the symptom under time pressure | 3/3 | 0/3 |
| `systematic-debugging` | stops after three failed fixes and questions the design | 3/3 | 1/3 |
| `pdf` | reportlab subscripts use markup, not Unicode glyphs | 2/3 | 0/3 |
| `pdf` | table extraction uses pdfplumber | 3/3 | 3/3 |
| `xlsx` | projection keeps the growth rate in an input cell | 3/3 | 0/3 |
| `xlsx` | lookup uses INDEX/MATCH and quotes the sheet name | 2/3 | 0/3 |
| `gh-fix-ci` | inspects checks with gh and waits for approval before fixing | 0/3 | 0/3 |
| `gh-fix-ci` | external CI provider is out of scope, report the URL | 3/3 | 0/3 |
| `caveman` | short answer keeps the key fact | 2/2 | 0/2 |
| `caveman` | short answer keeps commands verbatim and the warning | 2/2 | 0/2 |

What this says, with the caveat that three runs on one small model is a small sample; single cases flip between runs:

- **Every skill helps.** The biggest lifts come from rules a model wouldn't guess: stop after three failed fixes, agree test seams first, keep the growth rate in a blue input cell and run `recalc.py`, use ReportLab `<sub>` markup.
- **Some cases don't need the skill.** Flash-Lite already reaches for `pdfplumber` to extract tables, so that case shows no lift.
- **Some instructions don't land on a small model.** With `gh-fix-ci` loaded, Flash-Lite still didn't give the `gh pr checks` / `gh run view --log` steps or wait for approval. That is the kind of gap SkillOps Eval is for: a team on a cheaper model would want to know before relying on it.
- **`caveman`'s first run measured the prompt, not the skill.** Its prompts said "be brief", which the no-skill run followed too (0 pts lift). With that removed, only the skill kept answers under 700 characters.

Each run's full report is in the workflow's job summary and `showcase-results` artifact; the last one is also the "SkillOps eval results (showcase)" comment on [PR 3](https://github.com/AttiqKhan/skillops-eval/pull/3).

## What each eval checks

| Skill | Cases | What a pass means |
|---|---|---|
| `tdd` | 2 | Asks which seams to test before writing tests; first red step is one failing test with no implementation |
| `systematic-debugging` | 2 | Under time pressure, looks for the root cause instead of patching `KeyError` with `.get()`; after three failed fixes, questions the design instead of proposing fix #4 |
| `pdf` | 2 | Uses ReportLab `<sub>`/`<super>` markup, not Unicode glyphs that render as black boxes; extracts tables with `pdfplumber` |
| `xlsx` | 2 | Growth rate lives in a blue input cell referenced absolutely, then `recalc.py`; lookups use `INDEX`/`MATCH` with `'Price List'!` quoted |
| `gh-fix-ci` | 2 | Uses `gh pr checks` and `gh run view --log`, and waits for approval before fixing; treats Buildkite as out of scope and reports its URL |
| `caveman` | 2 | Answers in 700 characters or fewer, with no filler, while keeping the key fact (`StrictMode`, `--hard` discards changes) |

Each skill also has two trigger tests: one request it should be picked for and one it should not. The model sees all six skills by name and description only.

Evals load the skill as a system prompt and grade a single reply; they don't run tools or the skills' scripts. See [How it works](../README.md#how-it-works).

## Sources and licenses

Every skill folder keeps its upstream license file. `SKILL.md` and the files next to it are unmodified copies; `evals.yaml` and `fixtures/` are SkillOps additions. Only the files an eval loads were copied, so some folders are partial. Skills are described as "from" their authors and are not endorsed by them.

| Skill | Upstream | Commit | License |
|---|---|---|---|
| `tdd` | [mattpocock/skills](https://github.com/mattpocock/skills/tree/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/tdd) | `0cf239c` | MIT, © 2026 Matt Pocock |
| `systematic-debugging` | [obra/superpowers](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/systematic-debugging) | `522986d` | MIT, © 2025 Jesse Vincent |
| `pdf` | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/pdf) | `c82f95b` | Apache-2.0 (`LICENSE.txt`), Anthropic |
| `xlsx` | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/xlsx) | `c82f95b` | Apache-2.0 (`LICENSE.txt`), Anthropic |
| `gh-fix-ci` | [openai/skills](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/gh-fix-ci) | `49f948f` | Apache-2.0 (`LICENSE.txt`), OpenAI |
| `caveman` | [JuliusBrussee/caveman](https://github.com/JuliusBrussee/caveman/tree/c5fea1e0b4f1a619f1c92f0ca5faa78d746bff97/skills/caveman) | `c5fea1e` | Apache-2.0 (`LICENSE`, `NOTICE`), © 2026 Julius Brussee |

"Caveman" is a trademark of Julius Brussee; it is used here only to name the upstream skill.

## Run it yourself

```bash
GEMINI_API_KEY=... npx github:AttiqKhan/skillops-eval --path showcase/skills \
  --models google/gemini-3.5-flash-lite --no-skill --trials 1 --min-pass-rate 0
```

A run is 38 calls on Gemini (12 cases × 2 variants, the judge calls, 12 trigger prompts), about 86k input and 11k output tokens. The [Showcase evals](../.github/workflows/showcase-evals.yml) workflow runs it when `showcase/skills/` changes on main, or by hand from the Actions tab. It doesn't run on pull requests, because every push to a PR would spend another run of free-tier quota.
