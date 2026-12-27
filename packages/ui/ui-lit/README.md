# @efkit/ui-lit

[![npm](https://img.shields.io/npm/v/@efkit/ui-lit/alpha)](https://www.npmjs.com/package/@efkit/ui-lit)

The Lit bindings for Efkit UI features, mirroring `@efkit/ui-react` and `@efkit/ui-ripple`:
`useStore`, `useService`, `useSubscriptionRef`, the form hooks, dialog host and view, auth,
WebSocket and SSE hooks.

## Entrypoints

- `.`: dialog, store, services and form APIs.
- `./dialog`: `DialogHost`, `NativeDialog`, `DialogView`, `useDialog`, `useRenderDialog` and dialog types.
- `./form`: `useForm`, `useFormContext`, `useField` and form APIs/types.
- `./store`: `useStore`, `createStore`, `storageStore` and store types.
- `./services`: `useService`, `useSubscriptionRef`.
- `./oidc-client` (alias `./auth`): `useAuth` and auth APIs/types.
- `./ws`: `useWs`, `useWsEvent`, `useWsEvents` and WebSocket APIs/types.
- `./sse`: `useSse`, `useSseEvent` and SSE APIs/types.

Hooks are called while rendering a Lit functional component or `LitElement` rendered through
`@efkit/ui-platform-lit`. Each hook is backed by a Lit reactive controller attached to its host:
controllers subscribe while connected, clean up when disconnected, and ask Lit to update through
`requestUpdate`. Page environments and services come from Lit context.
