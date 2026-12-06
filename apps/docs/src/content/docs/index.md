---
title: Introduction
description: Build TypeScript applications with modules and Effect.
---

## What is Efkit?

Efkit is a TypeScript application toolkit. Modules register services and
handlers. Efkit runs them with Effect and manages their resources.

The host runs the application and chooses any network server. Efkit does not
start a default HTTP listener.

## Tooling

The [Efkit CLI](/tooling/scaffolding/) creates projects and adds modules and
capabilities. [tsdown](https://tsdown.dev/) and Rolldown build applications;
[`@efkit/compiler`](/tooling/compiler/) uses tsrs to lower decorators and
analyze service-key reads.

The Efkit workspace uses [Oxlint](https://oxc.rs/docs/guide/usage/linter.html)
and [Oxfmt](https://oxc.rs/docs/guide/usage/formatter.html) for linting and
formatting, `@effect/tsgo` for type-checking, and Vitest for tests. Knip reports
unused files, exports and dependencies; dependency-cruiser checks that imports
keep the package layering.

## Get started

[Create an app with the CLI](/get-started/installation/) to follow the
tutorials, or browse the [package index](/reference/packages/).
This development documentation describes the current workspace.
