---
title: Use the docs with an LLM
description: Give a coding assistant the Efkit documentation as plain Markdown with llms.txt.
---

The site publishes its documentation as plain Markdown for language models, in
the [llms.txt](https://llmstxt.org/) format. Point an assistant at one of these
files instead of the rendered pages:

| File                                 | Contents                                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| [`/llms.txt`](/llms.txt)             | The index: what Efkit is, and a link to every file below.                                            |
| [`/llms-small.txt`](/llms-small.txt) | The way in: getting started, fundamentals, tooling and UI, without asides and details.               |
| [`/llms-full.txt`](/llms-full.txt)   | Every guide, capability, extension and tooling page, without the generated API reference.            |
| `/_llms-txt/<set>.txt`               | One section: `get-started`, `fundamentals`, `guides`, `capabilities`, `extensions`, `ui`, `tooling`. |

Start with `llms.txt`: an assistant that follows its links takes only the
section the task needs. The full file is large, so prefer a section for a
task about one capability, such as `_llms-txt/capabilities.txt` for HTTP or
messaging, or `_llms-txt/ui.txt` for pages and the Vite plugin.

The files are built with the site from the same pages you read, so they match
the version you are reading. The API reference is generated from the packages'
declarations and is not in them; the [package index](/reference/packages/)
links each package's reference page.
