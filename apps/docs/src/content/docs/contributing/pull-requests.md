---
title: Pull requests
description: The target branch, the commit message and the description a change needs.
---

## Target branch

Open the pull request against `next`. It is the default branch and holds the
v3 alpha line, so a change to packages, examples, the documentation site or
the repository tooling lands there. `main` holds the stable v2 documentation
and receives documentation corrections only.

## Before you open it

- Agree on the direction in an issue first when you add a feature or change a
  public API.
- Run the checks that cover your change. [Development workflow](/contributing/workflow/#checks)
  lists them, and `pnpm check` runs all of them.
- Add a test for each fix you make, and for each behavior you add.
- Update what documents the behavior you changed: the package README, the
  guide page, or the design documents under `docs/` on GitHub.

## Describe the change

A reviewer reads the description before the code. Give it:

1. **The intent.** The bug or the need, with a link to its issue.
2. **The changes.** What the code does now, package by package, and what it
   stops doing. Name anything a user has to change.
3. **What it leaves out.** The related behavior you did not touch.
4. **How you verified it.** The commands you ran and what they printed.

## Commit message

Commits follow [Conventional Commits](https://www.conventionalcommits.org):
`type(scope): subject`, as in `fix(http): reject an empty route path`. The
release notes are generated from the commits between two releases, so the
subject states what changed for a user. The types are `feat`, `fix`, `perf`,
`refactor`, `docs`, `test`, `ci` and `chore`.

A change that breaks a public API marks the type with `!` and adds a
`BREAKING CHANGE:` footer that names the migration:

```text
feat(tasks)!: submit tasks through an Effect

BREAKING CHANGE: `TaskService.submit` returns an Effect. Yield it instead of awaiting a Promise.
```

## Review

CI runs the checks on the pull request, and a maintainer reviews the change.
Answer a review in the conversation or with a follow-up commit. The pull
request is squash-merged into one commit.
