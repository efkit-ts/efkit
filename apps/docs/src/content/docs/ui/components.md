---
title: Components
description: Write UI components, show server data and call server actions.
---

Efkit UI components are native to their renderer. Efkit supplies the page,
layout, or slot props, including the `data` its handler loaded.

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

Use the props supplied by the page, layout, or slot. A component types its
props with the matching interface from `@efkit/ui-platform`: `PageProps` for a
page, `LayoutProps` for a layout, `SlotProps` for a slot and `ErrorPageProps`
for an error page. The [list and detail example](/ui/slots/#render-a-slot-page)
renders a list and a named slot.

In Ripple, the component body is inside `@{ ... }`. A component has one output
root; a fragment (`<>...</>`) groups siblings. Use a fragment inside a
conditional branch too when the branch needs multiple sibling nodes.
Ripple supports a component-local `<style>` block. The example application's
shell uses one, and uses `:global(body)` for a body-wide rule.

## Show server data

A component's server data is the result of its handler's `handle()`, passed as
`data`. The example dashboard's page handler loads its stats and the component
renders them:

```ts
import type { PageProps } from "@efkit/ui-platform";

type Stats = { uptimeSeconds: number; nodeVersion: string };

export function Dashboard({ data }: PageProps<Stats>) @{
  <dl>
    <dt>Uptime</dt>
    <dd>{`${data.uptimeSeconds}s`}</dd>
    <dt>Node</dt>
    <dd>{data.nodeVersion}</dd>
  </dl>
}
```

See [data and services](/ui/data-and-services/) for loading it. The handler
runs on the server, so a component reads no service itself.

## Call the server from a component

`useDispatcher(Action)` turns a [server action](/ui/server-and-browser/#server-actions)
into a plain function, `(action) => Promise<result>`, that a component uses as
it wants: in an event handler, an effect, or both. It is the only way a
component reaches the server:

```ts
import { useDispatcher } from "@efkit/ui-platform-ripple";
import type { PageProps } from "@efkit/ui-platform";
import { track } from "ripple";
import { Bump } from "../actions/bump.actions";

export function Counter({ data }: PageProps<number>) @{
  const count = track(data);
  const bump = useDispatcher(Bump);
  <button onClick={async () => { count.value = await bump(new Bump({ delta: 1 })); }}>{count.value}</button>
}
```

Handle a failed call in the handler that awaits it: the Promise rejects with an
`Error`. To show what the action changed in the page itself, the
action calls `refresh()`; see
[showing the page again](/ui/server-and-browser/#showing-the-page-again-with-the-answer).
For hydration and the current limits of navigation, continue to
[Server and browser](/ui/server-and-browser/).
