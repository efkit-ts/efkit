---
title: Components and effects
description: Write UI components and run work in their Efkit environment.
---

Efkit UI components are native to their renderer. Efkit supplies the page,
layout, or slot props and the environment in which that component runs
supported work.

Ripple is the current runtime, so the component examples use Ripple syntax.

## Local component state

Use Ripple's `track` to hold component state:

```ts
import { track } from "ripple";

export function Counter() @{
  const count = track(0);
  <button onClick={() => count.value++}>{count.value}</button>
}
```

Client events require a browser entry and a mounted or hydrated component.
The [getting-started](/ui/getting-started/) application sends HTML only, so its
buttons do not become interactive by themselves.

## Render data

Use the props supplied by the page, layout, or slot. The
[list and detail example](/ui/slots/#render-the-slot) renders a list and a
named slot.

In Ripple, the component body is inside `@{ ... }`. A component has one output
root; a fragment (`<>...</>`) groups siblings. Use a fragment inside a
conditional branch too when the branch needs multiple sibling nodes.
Ripple supports a component-local `<style>` block. The example application's
shell uses one, and uses `:global(body)` for a body-wide rule.

## Load data in a component

`useEffectQuery` runs a value, Promise, generator, or Effect in the
component's environment. Call Ripple's `trackAsync` directly in the `.tsrx`
component so its compiler can identify the query:

```ts
import { serviceKey } from "@efkit/core";
import { useEffectQuery } from "@efkit/ui-platform-ripple";
import { trackAsync } from "ripple";
import { DashboardService } from "./dashboard.service.js";

export function Stats() @{
  @try {
    const stats = trackAsync(
      useEffectQuery(function* () {
        const dashboard = yield* serviceKey(DashboardService);
        return dashboard.stats();
      }),
    );
    <p>{`Uptime: ${stats.value.uptimeSeconds}s`}</p>
  } @pending {
    <p>Loading</p>
  } @catch (error) {
    <p>{error.message}</p>
  }
}
```

In this form the `@try` block is the component's single output. Its pending
and error branches are Ripple UI, not HTTP error handlers. The
[example dashboard](https://github.com/efkit-ts/efkit/blob/main/examples/example-ui/src/modules/dashboard/presentation/components/dashboard.tsrx)
uses this pattern.

On the server, work runs in the owning module's environment. In the browser,
the low-level mount API uses the Layer provided by the browser host. An
in-flight query is aborted when its component unmounts.

## Run work from a callback

`useEffectCallback` creates an event callback whose work runs in the
component's environment. It returns a Promise:

```ts
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { track } from "ripple";

export function Counter() @{
  const count = track(0);
  const increment = useEffectCallback(function* () {
    count.value = count.value + 1;
    return count.value;
  });
  <button onClick={() => increment()}>{count.value}</button>
}
```

Handle failures from application work in the callback or its caller. For
server functions, browser mounting, and the proof's current limits, continue
to [Server and browser](/ui/server-and-browser/).
