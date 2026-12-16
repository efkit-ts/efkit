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

Client events work once the browser has hydrated the page. The plugin's
generated browser entry does that, as
[Server and browser](/ui/server-and-browser/#hydration) describes.

## Render data

Use the props supplied by the page, layout, or slot. The
[list and detail example](/ui/slots/#render-a-slot-page) renders a list and a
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
import { useEffectQuery } from "@efkit/ui-platform-ripple";
import { trackAsync } from "ripple";
import { stats as readStats } from "./stats.actions";

export function Stats() @{
  @try {
    const stats = trackAsync(
      useEffectQuery(function* () {
        return yield* readStats();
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
[example dashboard](https://github.com/efkit-ts/efkit/blob/main/examples/example-ui/src/modules/dashboard/components/dashboard.tsrx)
uses this pattern with its action.

A query runs again when a tracked value (Ripple's `track`) that it reads changes.
The tracking covers what the function reads before its first `yield`, because
Ripple follows the part that runs synchronously; a read after a `yield` is not
followed. Changes made together rerun it once, with the latest value. A query
must not write a tracked value that it reads, or it reruns without end. To run
work only when asked, use `useEffectCallback` from an event handler.

On the server, work runs in the owning module's environment. In the browser,
it runs in the Layer the browser entry provides, which has none of the
module's services. Reach a service through a [server action](/ui/server-and-browser/#server-actions),
as above: it works on the server, on hydration, and when the browser navigates
to the page, where the component runs in the browser. A query that the server
already answered is not run again in the browser. An in-flight query is
aborted when its component unmounts.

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

Handle failures from application work in the callback or its caller. To run
work on the server from an event, call a
[server action](/ui/server-and-browser/#server-actions). For hydration and the
current limits of navigation, continue to
[Server and browser](/ui/server-and-browser/).
