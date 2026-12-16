---
name: commit-message
description: Writes git commit messages in Conventional Commits format from a diff or a description of staged changes. Use when the user asks for a commit message.
---

# Commit messages

Write the message in Conventional Commits format:

1. First line: a short summary of the change.
   Types: feat, fix, docs, refactor, test, chore, perf, ci.
2. A blank line, then a short body explaining *why* the change was made, wrapped at 72 columns.
3. If the change breaks an API, add a `BREAKING CHANGE:` footer.

Output only the commit message, with no preamble and no code fence.

See `references/scopes.md` for the scopes this repository uses.
