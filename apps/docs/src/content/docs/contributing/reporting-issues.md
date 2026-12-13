---
title: Reporting issues
description: What a bug report or a feature proposal needs before a maintainer can act on it.
---

Issues live in the [efkit-ts/efkit issue tracker](https://github.com/efkit-ts/efkit/issues).
Search the open issues first, and add what you know to an existing one instead
of opening a second.

## Bug reports

Add the `bug` label. A maintainer can act on a report that has:

- **A reproduction.** The smallest application or test that shows the
  problem. Paste it into the issue; a repository link alone is not enough.
- **The versions.** The `@efkit/*` packages, the Effect version and the
  runtime. Test the newest `alpha` and the newest stable release first, and
  say which of them are affected. A bug that is already fixed is still worth
  reporting when it affects a stable release.
- **What you expected.** The result the code should produce, and the result
  it produced instead.
- **The output.** The complete error text, with secrets removed.

Without a reproduction, a maintainer asks for one before investigating.

## Feature proposals

Add the `enhancement` label and describe three things:

- The problem: what you are building, and where Efkit stops you.
- The behavior you want, as an API sketch or a short example.
- The packages it touches, and any alternative you considered.

Efkit plans features as specs on the tracker. The
[roadmap](https://github.com/efkit-ts/efkit/blob/next/docs/roadmap.md) lists
what is already planned; a proposal that matches a planned item joins that
issue instead of opening a new one.

## Questions

Ask with the `question` label.

## Triage

A maintainer adds one of these labels to a new issue:

| Label              | Meaning                                             |
| ------------------ | --------------------------------------------------- |
| `good first issue` | Small and self-contained; suited to a first change. |
| `help wanted`      | Open to contributors.                               |
| `ready-for-agent`  | Fully specified; an agent can implement it.         |
| `wontfix`          | Efkit will not implement it.                        |
