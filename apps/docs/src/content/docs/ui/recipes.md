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
import type { UiPageInput, UiPageModule } from "@efkit/ui-platform";
import { Page } from "@efkit/ui-platform";
import { Account } from "../components/account.tsrx";

@Page(Account, "/account")
export class AccountPage implements UiPageModule<{ theme: string }> {
  load({ request }: UiPageInput) {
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
