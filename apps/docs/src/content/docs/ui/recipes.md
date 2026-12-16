---
title: Recipes
description: Short, verified solutions for common Efkit UI tasks.
---

## Set a page's title

A page's component can render its own `<head>`. Ripple puts it in the
document's head, before the layout's:

```ts
export function Counter() @{
  <>
    <head>
      <title>Counter</title>
    </head>
    <h1>Server counter</h1>
  </>
}
```

Keep the title out of the layout's `<head>`: both titles would be written, and
the browser uses the first, which is the page's. Put each page's title in the
page.

## Read a cookie or a header

`load()` receives the request:

```ts
import type { PageInput, PageModule } from "@efkit/ui-platform";
import { Page } from "@efkit/ui-platform";
import { Account } from "@modules/accounts/components/account.tsrx";

@Page(Account, "/account")
export class AccountPage implements PageModule<{ theme: string }> {
  load({ request }: PageInput) {
    const cookies = request.headers.get("cookie") ?? "";
    return { theme: /(?:^|; )theme=(\w+)/.exec(cookies)?.[1] ?? "light" };
  }
}
```

`input.event` is the HTTP handler's context, with what middleware set. Read
the signed-in user from there, and from a layout's `load()` when every page
under it needs it; a page receives the layouts' results as `parents`.

## Handle a failing server action

When a server action throws or fails, the call rejects in the browser with an
`Error` that carries the server's message. In a callback, handle the failure
with Effect, because `try`/`catch` around a `yield*` does not see an Effect's
failure:

```ts
import { track } from "ripple";
import { Effect } from "effect";
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { save } from "../actions/save.action";

export function SaveButton() @{
  const message = track("");
  const run = useEffectCallback(function* () {
    message.value = yield* save().pipe(
      Effect.as("Saved"),
      Effect.catch((error) => Effect.succeed(String(error.message))),
    );
  });
  <>
    <button onClick={() => run()}>Save</button>
    <p>{message.value}</p>
  </>
}
```

An uncaught failure rejects the promise `useEffectCallback` returns, which the
browser reports as an unhandled rejection. Validate input in the action
itself: a call arrives from the browser and is not trusted.

## Serve an API beside the pages

Pages and HTTP handlers share one application. List handlers in the same
`UseHttp` as `static`:

```ts
@Module()
@UseHttp({ handlers: [HealthHandler] }, { static: files })
@UseUi({ routes: [AppLayout, HomePage] })
export class AppModule {}
```

Handlers use the routes your pages do not; see [HTTP](/capabilities/http/) for
handlers.

## Test a page without a socket

Serve the application in process and read the document. The example's helper
[`server.test-helper.ts`](https://github.com/efkit-ts/efkit/blob/next/examples/example-ui/test/server.test-helper.ts)
provides `serve(AppModule, RippleUiPlatform.layer())`, which starts the
application at the first request and answers `get(path)` without binding a
port:

```ts
const app = serve(AppModule, RippleUiPlatform.layer());
const response = await app.get("/counter");
expect(response.status).toBe(200);
await app.close();
```

Under Vitest, `virtual:efkit/*` modules need aliases to small stand-ins, as the
repository's `vitest.config.ts` does for the example, and `.tsrx` files need
the Ripple plugin.

## Share state with Effect's Atom

Efkit ships no state container: a component's own state is Ripple's `track`.
For state shared by many components, or written from a service, use Effect's
`Atom`. Import it from `effect/reactivity`; the browser bundle grows only when
a component uses it (about 25 kB gzip), and an app that never imports it pays
nothing. The bridge to Ripple is a subscription feeding a tracked value, which
the component owns and closes when it unmounts:

```ts
import { effect, track } from "ripple";
import { Atom, AtomRegistry } from "effect/reactivity";

export const registry = AtomRegistry.make();
export const count = Atom.make(0);
export const doubled = Atom.make((get) => get(count) * 2);

export function Counter() @{
  const value = track(registry.get(count));
  const twice = track(registry.get(doubled));
  effect(() => {
    const stopCount = registry.subscribe(count, (next) => {
      value.value = next;
    });
    const stopDoubled = registry.subscribe(doubled, (next) => {
      twice.value = next;
    });
    return () => {
      stopCount();
      stopDoubled();
    };
  });
  <button onClick={() => registry.update(count, (n) => n + 1)}>{`${value.value}/${twice.value}`}</button>
}
```

A write from a handler or from any code that holds the registry reaches every
component that subscribed, and derived atoms recompute. The registry here is
module-level, so each browser tab has its own; it is not rendered by the
server, so a page that reads an atom starts from the atom's initial value.

## Follow data that changes

A service holds a `SubscriptionRef`; its `changes` is a `Stream` that gives the
current value and then each update. An action returns it, and a component follows
it with `useEffectStream`, so every open page shows the change as it happens:

```ts
// visitors.service.ts: a service of the module
import { Effect, SubscriptionRef } from "effect";

export class VisitorsService {
  readonly #visits = Effect.runSync(SubscriptionRef.make(0));
  next() {
    return SubscriptionRef.updateAndGet(this.#visits, (visits) => visits + 1);
  }
  get visits() {
    return SubscriptionRef.changes(this.#visits);
  }
}
```

The module is `visibility: "global"` when a page other than its own calls the
action. [Server and browser](/ui/server-and-browser/#streams) shows the action and
the component.

## Watch the runtime in the Effect devtools

Efkit opens a span for the lifecycle stages of the server and for the work a page
runs, so the Effect devtools show a request from the server to the browser's
queries, callbacks and streams. Connect the server from `main`:

```ts
import { DevTools } from "effect/devtools";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([NodeHttpServer.layer(createServer, { port }), RippleUiPlatform.layer()]),
    Effect.provide(DevTools.layer()),
  ),
);
```

and the browser from `vite.config.ts`, for `vite` only; `vite build` never adds it:

```ts
efkit({ renderer: ripple(), devtools: true }); // or devtools: { url: "ws://localhost:34437" }
```

Both connect to the address the devtools listen on, `ws://localhost:34437` by
default, and retry until they are there.

## Run the server on Bun

Vite builds and serves in development on Node. The built server is plain
JavaScript for Node or Bun: `bun dist/server/main.js` runs the same
`src/main.ts` that uses `NodeHttpServer`. A server entry may also use
`BunHttpServer.layer({ port })` and `BunRuntime.runMain` from
`@effect/platform-bun`, but then `pnpm dev` cannot start it, since development
runs on Node. `efkit create --ui ripple --runtime bun` sets `start` to the Bun
command.

## Add Tailwind

See [styles and Tailwind](/ui/vite/#styles-and-tailwind).

## Deploy

Build, then run the server bundle with the production dependencies beside it:

```dockerfile
FROM node:24
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile --prod
COPY dist ./dist
ENV PORT=3000
CMD ["node", "dist/server/main.js"]
```

`dist/client` holds the hashed assets and `public/`; the application serves
them, so a CDN in front is optional.
