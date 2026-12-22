# UI feature guidelines

Applies to `packages/ui`: `@efkit/ui`, the runtime variants `@efkit/ui-react` and
`@efkit/ui-ripple`, and the platform packages. Inherit the repository and
[package guidelines](../AGENTS.md).

## Layer features

Layer features are the browser/page services provided through the page Layer: dialog, auth,
HTTP, WebSocket and server-sent events. Forms are per-instance, token-owned state, not layer services.

### Services are the public API

- Layer features expose Effect service tokens. Dialog and auth have fixed tokens; HTTP, WebSocket
  and SSE have one token per configured client. The token is what users provide and resolve.
- Users work through the service:
  - in a component: `useService(Token)` from `@efkit/ui-react/services` or
    `@efkit/ui-ripple/services`;
  - in a generator or Effect in the browser page environment: `yield* Token`;
  - in plain code or tests: `yield* Token` in an Effect with the Layer, or the token's `create()`
    where provided.
- There is no `useLayer`; `useService` is the component hook.
- `@UseLayer` is backend module DI and is not part of this convention. Browser features are
  provided in the browser Layer: `ReactBrowser.layer({ services })`,
  `RippleBrowser.layer({ services })` or `createClientEnvironment(layer)`. Configured HTTP, WebSocket
  and SSE clients register their layers when their factories run. Browser startup snapshots these
  definitions, builds instances per environment and merges explicit services with override precedence.
  Fixed features such as `DialogService.layer()` are provided explicitly.

### Naming

- Layer token: `<CapabilityName>Service` (`DialogService`, `AuthService`, `HttpService`,
  `WsService`, `SseService`).
- Provided shape/capability: the natural name (`Dialog`, `Auth`, `HttpClient`, `WsClient`).
- Internal state context: `<CapabilityName>Store` (`DialogStore`, `AuthStore`, `HttpStore`,
  `WsStore`).
- Layer: `Token.layer(options?)` for a fixed token and `token.layer` for a configured client.
  Do not export a separate `xLayer` value.
- Multi-instance token factory: `create<CapabilityName>(options?)` (`createHttpClient`). It
  returns a token, never a live instance; do not name it after the service
  (`createHttpService` is wrong).
- Runtime hook: `use<CapabilityName>(...)`.

### Layers and stores

- A single-instance feature has a fixed token and a static layer: `DialogService.layer()`,
  `AuthService.layer(options?)`. The layer builds the store layer and
  the service layer; the service `yield*`s its store.
- A multi-instance feature (`createHttpClient`, `createWsClient`, `createSseClient`) returns a
  distinct token with `.layer` and registers that layer with the shared client declarations.
  Register definitions, not live instances; registration must not build clients or read browser globals.
  Each token has its own store; WebSocket and SSE hooks resolve
  the read-only store from that token rather than from a shared key.
- The feature's state is a store service (`*Store`) provided in the Layer. The store is
  internal state context, not the user API. Feature services `yield*` the store; runtime hooks
  may resolve the store behind the scenes to subscribe, but users work through the service or
  hook and do not call `useStore` on feature internals.
- Store token visibility is selective: expose the store token only when runtime hooks
  need to subscribe. Keep state internal when no hook
  needs it (`HttpStore`) with `Layer.provide`; use `Layer.provideMerge` when the store must
  stay in the Layer context for hooks.
- `createStore` and `useStore` remain building blocks for users' own stores.
- A layer that owns a resource uses `Layer.effect` and releases it in the layer scope
  (`Effect.acquireRelease` or `Effect.addFinalizer`), such as closing a WebSocket client.

### Runtime hooks

- Hooks resolve the service (and its internal store when needed) from the page environment
  with `useService` and return reactive state/actions. They must not expose a store as the
  user API.
- Fixed single-instance features use bare hooks: `useDialog()`, `useAuth()`.
- Multi-instance hooks take the token first: `useWs(token)`, `useWsEvents(token, pattern, handler)`,
  `useSse(token)`, `useSseEvent(token, name, handler)`. Users can also resolve `useService(token)`.
- Hooks must tolerate `useService` returning `undefined` (SSR or a missing Layer) and no-op.
- In `@efkit/ui-react` and `@efkit/ui-ripple`, keep each feature in its own folder (`dialog/`,
  `auth/`, `form/`, `ws/`). Shared runtime hooks
  (`useService`, `useStore`, `useSubscriptionRef`) stay in `services/`; public entrypoint barrels
  stay at `src/` root.

### Environment limits

- Browser Layer services resolve in components (`useService`) and in generators/Effects run
  through the browser page environment (`yield* Token`).
- Server actions and server `handle()` run in the server environment, not the browser Layer;
  browser-layer services are unavailable there (`yield* Token` fails; `useService` is
  `undefined` during SSR). The server action mechanism stays unchanged.
