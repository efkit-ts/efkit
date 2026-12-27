# @efkit/ui-lit

[![npm](https://img.shields.io/npm/v/@efkit/ui-lit/alpha)](https://www.npmjs.com/package/@efkit/ui-lit)

The Lit bindings for Efkit UI features, mirroring `@efkit/ui-react` and `@efkit/ui-ripple`:
stores, services, `SubscriptionRef`, forms, dialogs, auth, WebSocket and SSE.

## Entrypoints

- `.`: dialog, store, services and form APIs.
- `./dialog`: `DialogHost`, `NativeDialog`, `DialogView`, `RenderDialogController`, `useDialog` and dialog types.
- `./form`: `FormController`, `FieldController`, `FormContextController`, `useForm`, `useFormContext`, `useField` and form APIs/types.
- `./store`: `StoreController`, `useStore`, `createStore`, `storageStore` and store types.
- `./services`: `SubscriptionRefController`, `useService`, `useSubscriptionRef`.
- `./oidc-client` (alias `./auth`): `AuthController`, `useAuth` and auth APIs/types.
- `./ws`: `WsController`, `WsSubscriptionController`, `useWs`, `useWsEvent`, `useWsEvents` and WebSocket APIs/types.
- `./sse`: `SseController`, `SseEventController`, `useSse`, `useSseEvent` and SSE APIs/types.

Controllers extend `EfkitController` from `@efkit/ui-platform-lit/controllers` and consume the page
Effect environment directly: the browser client environment in the browser, or the level bound to a
server-rendered element on the server. They subscribe to service-owned stores while connected, call
`host.requestUpdate()` on changes, and clean up on disconnect. Services own mutations and stores.

`use*` exports are property or method decorators for LitElement classes:

```ts
import { useForm } from "@efkit/ui-lit/form";
import { LitElement, html } from "lit";

class SignupPage extends LitElement {
  @useForm(SignupForm, { initialValues: { email: "", name: "" } })
  private form!: ReturnType<typeof SignupForm.create>;

  render() {
    return html`${this.form.field("/email").value()}`;
  }
}
```
