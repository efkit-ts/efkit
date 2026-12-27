# @efkit/ui-platform-lit

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform-lit/alpha)](https://www.npmjs.com/package/@efkit/ui-platform-lit)

The Lit runtime for Efkit UI. It renders functional Lit template components and `LitElement`
custom elements on the server with `@lit-labs/ssr`, hydrates them in the browser, and provides the
router, page environment and server-action call hooks for Lit applications.

## Entrypoints

- `.`: server platform (`LitUiPlatform`, `litUiPlatform`, `stream`, call hooks and prop types).
- `./hydration`: browser host (`LitBrowser`), `rpc`, call hooks, `LitUiEnvironment` and shared
  hydration types.
- `./environment`: `LitUiEnvironment` (also exported as `LevelEnvironment`) and `Environment`.
- `./hooks`: the hook runtime shared with `@efkit/ui-lit`.
- `./router`: `useRouter` and the router types.
- `./vite`: `lit()` renderer for `@efkit/vite`.

```ts
import { LitUiPlatform, stream, useDispatcher } from "@efkit/ui-platform-lit";
import { createWsClient } from "@efkit/ui/ws";
```

`LitUiPlatform.layer({ streaming: true })` provides the server runtime. Pages, layouts and slots
receive `PageProps`, `LayoutProps` and `SlotProps`; slots and `children` are Lit renderables.
`stream(promise, fallback)` renders the fallback in the streamed shell and replaces it when the
promise settles.
