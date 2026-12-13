---
title: Renderer
description: Register an injectable rendering adapter.
---

`@efkit/renderer` defines the `Renderer<Input, Args>` contract and registers a
selected adapter under an application-owned token.

```tsx
import type { Renderer } from "@efkit/renderer";
import type { Component } from "@kitajs/html";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { UseRenderer } from "@efkit/renderer";
import { jsxRenderer } from "@efkit/renderer-jsx";

type GreetingProps = { name: string };

const Greeting: Component<GreetingProps> = ({ name }) => <p safe>Hello {name}</p>;
const ViewRenderer =
  createToken<Renderer<Component<GreetingProps>, [GreetingProps]>>("view-renderer");

class Views {
  *greet(name: string) {
    const renderer = yield* serviceKey(ViewRenderer);
    return renderer.render(Greeting, { name });
  }
}

@Module()
@UseRenderer({ token: ViewRenderer, adapter: jsxRenderer() })
@UseLayer(Views)
class ViewsModule {}
```

Resolve the token with `serviceKey` in a service owned by the declaring module.
An adapter can be a definition containing its provider or a token the module
already provides. Register an adapter definition once; other registrations can
select its token.

## A custom adapter

A renderer is any object with one method:

```ts
interface Renderer<Input, Args extends unknown[] = []> {
  render(input: Input, ...args: Args): Promise<string>;
}
```

Register a custom class with `UseLayer`, and alias it to the application-facing
renderer token with `UseRenderer`:

```ts
import { createToken, Module, UseLayer } from "@efkit/core";
import { UseRenderer, type Renderer } from "@efkit/renderer";

type OrderStatus = "paid" | "pending";
const StatusRenderer = createToken<Renderer<OrderStatus>>("status-renderer");

class StatusHtml implements Renderer<OrderStatus> {
  render(status: OrderStatus) {
    return Promise.resolve(status === "paid" ? "<p>Paid</p>" : "<p>Payment pending</p>");
  }
}

@Module()
@UseLayer(StatusHtml)
@UseRenderer({ token: StatusRenderer, adapter: StatusHtml })
class OrderViewsModule {}
```

Consumers inject `StatusRenderer`; the adapter can change without rewriting
call sites. Use `Renderer<Input, [Options]>` when a renderer takes a second
argument.

See the [`@efkit/renderer` reference](/api/renderer/), the
[JSX renderer](/extensions/renderer-jsx/), and
[Write your extension](/extensions/write-your-extension/).
