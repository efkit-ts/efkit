---
title: Renderer
description: Register an injectable rendering adapter.
---

`@efkit/renderer` defines the `Renderer<Input, Args>` contract and registers a
selected adapter under an application-owned token.

```ts
import type { ReactElement } from "react";
import { createToken, Module } from "@efkit/core";
import { UseRenderer, type Renderer } from "@efkit/renderer";
import { reactRenderer } from "@efkit/renderer-react";

const ViewRenderer = createToken<Renderer<ReactElement>>("view-renderer");

@Module()
@UseRenderer({ token: ViewRenderer, adapter: reactRenderer() })
class ViewsModule {}
```

Resolve the token with `serviceKey` in a service owned by the declaring module.
An adapter can be a definition containing its provider or a token the module
already provides. Register an adapter definition once; other registrations can
select its token.

## A custom adapter

A renderer is any object with one method:

```ts
import type { Renderer } from "@efkit/renderer";

interface Renderer<Input, Args extends unknown[] = []> {
  render(input: Input, ...args: Args): Promise<string>;
}
```

Pass its token to `UseRenderer`, and provide it with `UseLayer`:

```ts
import { Module, UseLayer } from "@efkit/core";
import { UseRenderer } from "@efkit/renderer";

class MarkdownView {
  render(markdown: string) {
    return Promise.resolve(toHtml(markdown));
  }
}

@Module()
@UseLayer(MarkdownView)
@UseRenderer({ token: MarkdownView, adapter: MarkdownView })
class ViewsModule {}
```

See the [`@efkit/renderer` reference](/api/renderer/), the
[React renderer](/extensions/renderer-react/), and
[Write your extension](/extensions/write-your-extension/).
