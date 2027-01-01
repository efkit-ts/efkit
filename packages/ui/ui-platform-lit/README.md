# @efkit/ui-platform-lit

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform-lit/alpha)](https://www.npmjs.com/package/@efkit/ui-platform-lit)

The Lit runtime for Efkit UI. It renders functional Lit template components and `LitElement`
custom elements on the server with `@lit-labs/ssr`, hydrates them in the browser, and provides the
router, Effect environment controllers and server-action helpers for Lit applications.

## Entrypoints

- `.`: server platform (`LitUiPlatform`, `litUiPlatform`, `stream`, call helpers and prop types).
- `./hydration`: browser host (`LitBrowser`), `rpc`, call helpers, `LitUiEnvironment` and shared
  hydration types.
- `./environment`: `LitUiEnvironment` (also exported as `LevelEnvironment`) and `Environment`.
- `./controllers`: `EfkitController`, `environmentOf`, `defineProperty` and level types.
- `./router`: `RouterController`, `useRouter` and the router types.
- `./vite`: `lit()` renderer for `@efkit/vite`.

```ts
import { LitUiPlatform, stream, useDispatcher } from "@efkit/ui-platform-lit";
import { createWsClient } from "@efkit/ui/ws";
```

`LitUiPlatform.layer({ streaming: true })` provides the server runtime. Pages, layouts and slots
receive `PageProps`, `LayoutProps` and `SlotProps`; slots and `children` are Lit renderables.
`stream(promise, fallback)` renders the fallback in the streamed shell and replaces it when the
promise settles. `LitUiPlatform.layer({ lang: "en" })` writes the document's language as
`<html lang>`.

Controllers extend `EfkitController` and resolve services through the page Effect environment:
the browser's single client environment (`createClientEnvironment`, built from `create*` layers and
the app layer) or the server level bound to each rendered element. There is no Lit context layer
and no hook dispatcher.

`useDispatcher` and `useRouter` are property decorators for LitElement classes. `useServerAction`
and `useEffectCallback` wrap a function as a callable field and resolve the host's environment when
called: `archive = useServerAction(this, function* (id) { … })` and
`refresh = useEffectCallback(this, function* (id) { … })`.
