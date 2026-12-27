# @efkit/ui

[![npm](https://img.shields.io/npm/v/@efkit/ui/alpha)](https://www.npmjs.com/package/@efkit/ui)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui)

The dialogs, stores, forms, standalone event bus factory, optional browser OIDC auth service,
UI message channel, and optional HTTP, WebSocket and server-sent event services, features of the
browser that every component runtime shares, in one package. Each feature has its own entrypoint:
`./dialog`, `./form`, `./store`, `./event-bus`, and the optional `./channel`, `./oidc-client`,
`./http`, `./ws` and `./sse`; the root barrel re-exports the non-optional features. A dialog is one page-scoped `DialogService` provided by an Effect
`Layer`, keeps its queue and view context in one `SubscriptionRef`, and renders nothing: the
runtime's package, `@efkit/ui-ripple/dialog`, `@efkit/ui-react/dialog` or `@efkit/ui-lit/dialog`, draws it with `DialogHost` or a
component of the application's own.

## Dialog

The page's dialog service is `DialogService`, provided once per page by `DialogService.layer()`.
Provide it in the browser Layer's `services` (`ReactBrowser.layer({ services: DialogService.layer() })`)
or in a test Layer; the browser host does not include it automatically. `DialogService` is the `Dialog` facade; `DialogStore`
is its state context (`state`, `ask`, `render`), kept in the Layer for the host and hooks.
`dialogOf(store)` binds `alert`, `confirm` and `prompt` to a store for plain code and tests; in a
component, use `useDialog()` from `@efkit/ui-react/dialog` or `@efkit/ui-ripple/dialog`, which
resolves the page's service and falls back to the browser's own dialogs when there is none:

```ts
import { DialogService } from "@efkit/ui/dialog";
import { Effect } from "effect";

const remove = Effect.gen(function* () {
  const { alert, confirm, prompt } = yield* DialogService;
  if (!(yield* confirm("Delete this user?", { title: "Users" }))) {
    return;
  }
  yield* Effect.promise(() => removeUser());
  yield* alert("Deleted");
  const name = yield* prompt("Name the replacement?", { defaultText: "Ada" }); // string | null
  return name;
});
```

Each dialog is an `Effect` that ends with the answer, with `promise()` for an event handler that
awaits it instead of running an Effect:

```ts
if (await confirm("Delete this user?").promise()) {
  await removeUser();
}
```

The store's `state` is a `SubscriptionRef<DialogState>` with the view context and the waiting
dialogs, oldest first. `store.render(view, options)` sets the view and what every dialog says,
and returns what restores the previous context when the view is still the same one.
`shownDialog(store, state)` derives the first waiting dialog's `DialogProps`, with the
`onSubmit` and `onCancel` that end the call that asked. A host subscribes to `state` with
`useSubscriptionRef` and draws the dialog in a portal over the page.

Dialogs asked together wait in turn, and a call that is interrupted closes its dialog. The
[UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-ripple) asks dialogs
on `/dialog`.

## Store

A store is a value a component or service reads with `get()` and follows with `subscribe(listener)`,
which returns the function that stops the subscription. A writable store adds `set(value)`.
`createStore(initial)` makes a writable store; `Store` and `WritableStore` are their types. The
variant packages read a store in a component with `useStore`.

`storageStore(storage, { prefix? })` adapts a Web Storage-compatible object to a `StateStore`
(`get`, `set`, `remove`, `getAllKeys`) and falls back to memory when storage is unavailable or
throws. It is exported from `@efkit/ui/store` (and the root barrel); `@efkit/ui/oidc-client` re-exports it and uses it for its default
`stateStore` and `userStore`.

## Event bus

`createEventBus(lifecycle, options)` from `@efkit/ui/event-bus` builds a standalone browser-safe event bus for a UI lifecycle.
It needs no `EventModule`, application or module graph, and each bus owns the handler and middleware
instances it creates.

```ts
import { Middleware, On, OnStage, type EventLifecycle } from "@efkit/event-bus";
import { createEventBus } from "@efkit/ui/event-bus";

const Lifecycle = { before: ["validate"], after: ["result"] } as const satisfies EventLifecycle;

@Middleware()
class Auth {
  @OnStage(Lifecycle, "validate")
  authenticate() {}
}

@On("ui:load")
class Load {
  handle() {
    return "loaded";
  }
}

const bus = createEventBus(Lifecycle, { handlers: [Load], middleware: [Auth] });
await bus.dispatch("ui:load");
await bus.close();
```

`options` accepts `handlers`, `middleware`, `errorHandlers`, `timeout` and the optional module,
runner, operation scope and module-effect-context inputs. `CreateEventBusOptions` is its type.

## Channel

`createChannel<Events>(name, options?)` from `@efkit/ui/channel` creates a UI-only, cross-tab
message channel token. It is an Effect service token with `.layer` registered for browser startup;
the factory touches no browser global. Resolve the client in a generator or Effect with
`yield* PaymentNotification`, or in a component with `useService(PaymentNotification)` from the
runtime package. Emit typed events with `client.emit(type, payload)` and subscribe with
`client.on(type, listener)` or `client.on(ALL_EVENTS, listener)`; the wildcard listener receives
the discriminated `ChannelEvent<Events>` union. Listeners in the same tab are called synchronously
and isolated from each other; `on` returns an idempotent unsubscribe function.

`@efkit/ui-react/channel` and `@efkit/ui-ripple/channel` export `createChannelHook(token)`, which
binds the token to the renderer's hook. The hook accepts an event name with that event's payload or
`ALL_EVENTS` with the discriminated union, runs handlers in the page environment (sync, async,
generator or Effect), keeps the latest handler without resubscribing, and unsubscribes and aborts
in-flight work on unmount. It no-ops during SSR or when no layer provides the token.

Cross-tab delivery uses a lazily created `BroadcastChannel` per channel
(`efkit:ui:channel:<name>`), which structured-clones payloads across same-origin tabs; local
listeners receive the same payload by reference. When `BroadcastChannel` is unavailable or its
construction fails, the channel falls back to local-only delivery. `options.transport` replaces the
wire for tests or custom hosts.

```ts
import { ALL_EVENTS, createChannel } from "@efkit/ui/channel";

type PaymentEvents = {
  completed: Payment;
  failed: PaymentError;
};

export const PaymentNotification = createChannel<PaymentEvents>("payment");
```

Auth, WebSocket and SSE service tokens also expose a `.channel` with the same `ChannelClient` and
`createChannelHook` API. The feature runtime depends on the channel: it emits its events into the
channel and, for WebSocket and SSE, manages its server or native subscriptions from the channel's
subscribe/unsubscribe lifecycle. Feature channels are local to the tab; use `createChannel` when
cross-tab delivery is needed.

## Auth

The optional `@efkit/ui/oidc-client` entrypoint wraps `oidc-client-ts` in a renderer-neutral service.
`createOidcClient(options?)` returns a distinct token and registers its layer for browser startup.
Declare it in a shared module imported before mounting. Each browser environment builds its own
`Auth` service and store; the token's `.layer` is also available for explicitly provided Effects
and tests. `oidc-client-ts` is an optional peer dependency.

```ts
import { createOidcClient } from "@efkit/ui/oidc-client";
import { Effect } from "effect";

const AccountAuth = createOidcClient({
  authority: "https://idp.example.com",
  clientId: "orders-web",
});
const program = Effect.gen(function* () {
  const auth = yield* AccountAuth;
  yield* auth.discover();
  yield* auth.signIn({ returnTo: "/account?tab=1" });
  const token = yield* auth.accessToken(); // renews when expired or within 30s
  return token;
});
```

Omit `metadata` to discover `${authority}/.well-known/openid-configuration` lazily, or supply
`metadata` (and optionally `signingKeys`) to skip discovery and JWKS requests. Supplied metadata
uses camelCase endpoints and is validated against the authority. The default redirect URI is the
current clean page, the default scope is `openid profile email`, silent renew is opt-in, and PKCE
and public clients are enforced: a client secret, `disablePkce: true`, or a response type other
than `code` fails with an `AuthError` (`code: "config"`).

The auth store holds only `{ status, user, error, returnTo? }`; tokens stay with `UserManager` and are
never written to the store. Read them through `accessToken()` on demand, or pass
`{ renewIfExpired: false }` for a raw read. `start()` is idempotent and loads the persisted user or
handles an OIDC callback URL; `handleCallback(url?)` processes a callback directly, cleans only
the OIDC response parameters from the address bar, and validates `returnTo` as a local path.
`signIn`, `signOut`, `renew`, `discover` and `accessToken` return `AuthEffect`s that fail with
`AuthError` and record the same error in state. On the server the state stays `loading` and
actions fail with `code: "unavailable"`. The layer scope disposes the OIDC manager; there is no
public `dispose()` on the service.

`stateStore` defaults to `localStorage` with the `efkit.auth.` prefix and `userStore` to
`sessionStorage` with the same prefix, both through `storageStore` from `@efkit/ui/store`. Components use
`useAuth(AccountAuth)` from `@efkit/ui-react/oidc-client` or `@efkit/ui-ripple/oidc-client` follows the store and returns the actions; `authHeaders(auth)` adapts the
resolved `Auth` service to the generic header provider accepted by `@efkit/ui/http`. The token's
`.channel` emits `state` (`AuthState`) and `error` (`AuthError`) events, so components can also use
`createChannelHook(AccountAuth.channel)`; `AuthService.channel` is the channel for the fixed
`AuthService` layer.

## HTTP

The optional `@efkit/ui/http` entrypoint exports `createHttpClient`, which returns an `HttpService`
token (one per call) for a browser HTTP client over Effect's `HttpClient` and `FetchHttpClient` with
a hidden EventBus lifecycle. The factory registers its layer for browser startup.
`HttpService.layer` provides the client and closes it with the layer
scope; `HttpService.create()` returns an unmanaged client for plain code and tests. Typed requests
take a descriptor from `createApi<Paths>()` in `@efkit/utils` and return parsed data as an Effect with
`.promise()`; raw `request({})` and `get` return the raw `HttpClientResponse` without parsing or
status mapping. The client owns the default transport (or takes a configured `httpClient`), base
URL, default headers or header provider, timeout and default JSON parser.

```ts
import { createHttpClient } from "@efkit/ui/http";
import { createApi } from "@efkit/utils";
import type { Paths } from "./generated/paths.js";

const api = createApi<Paths>();
const HttpService = createHttpClient({ baseUrl: "https://api.example.com" });

// Plain code and tests: create an unmanaged client and close it when done.
const http = HttpService.create();
const order = await http.request(api.get("/orders/{id}", { id: "1" })).promise();
const response = await http.get("/health").promise();
await http.close();

// Browser page code resolves the automatically registered client with yield* HttpService.
```

A typed request accepts `{ schema }` (an Effect `Schema` or a parser function) or `{ parser }`; a
configured `parser` overrides the default JSON parser. `204`, `205`, content-length `0` and empty
bodies yield `undefined`; non-2xx responses fail with an `ApiError` (`_tag: "ApiError"`, `status`,
parsed `body`, live `response`). A header provider's headers win over request headers, which win
over client defaults; provider and parser failures propagate in the typed error union.
`authHeaders(auth)` from `@efkit/ui/oidc-client` is the optional OIDC adapter; `@efkit/ui/http` has no
auth dependency. `close()` drains/closes the internal bus and releases the transport, and the layer
finalizer calls it. `createHttpClient` reads no browser globals at module evaluation, so SSR
loading is safe.

## WebSocket

The optional `@efkit/ui/ws` entrypoint exports `createWsClient(options?)`. Each call creates a
distinct token and registers its `.layer` for browser startup, providing a client for one
`@efkit/messaging-ws` endpoint. The
`WsClient` shape has `socketId`, `status`, `connect()`, `close()` and `on(name, listener)`, where
`name` is an exact event name. It speaks the endpoint's CloudEvents JSON frames over Effect
`Socket`, reads no browser globals and opens nothing until the first hook or `connect()` call, so
importing it on the server is safe. The token's `.channel` emits `connected`, `disconnected` and
every subscribed server event by its exact name (`WsEvent` payload); `createChannelHook(token.channel)`
can subscribe to them and changing the literal name, such as `` `product_detail:${id}` ``, resubscribes.

```ts
import { createWsClient } from "@efkit/ui/ws";
import { Effect } from "effect";

const Products = createWsClient({ url: "/products/ws", prefix: "com.acme" });
const Chat = createWsClient({ url: "/chat/ws", prefix: "com.acme" });
const program = Effect.gen(function* () {
  const ws = yield* Products;
  ws.on("product_detail:42", (event) => {
    console.log(event.name, event.data);
  });
  ws.connect();
});
```

Declare clients in shared modules imported before browser mount. Every browser environment builds
its own snapshot of registered layers and owns their cleanup; later declarations apply to later
environments. Explicit browser `services` take precedence, and a token's `.layer` remains available
for standalone Effects and tests.

`url` defaults to `/ws` and resolves relative to the page; a function URL is re-evaluated for each
attempt. `prefix` defaults to `com.efkit` and must match the application's CloudEvents prefix
(`com.<app.name>`). `protocols`, `reconnect` (default `true`), `reconnectDelay` (default `500`),
`reconnectMaxDelay` (default `30000`), `maxRetries`, `retryOnClose`, `heartbeat` (default
`{ interval: 30000, timeout: 10000 }`), `openTimeout` and `webSocket` configure the connection.
Each connection gets a new `socketId`.

`WsState` is `{ status, socketId, retryAttempt, nextRetryAt, lastClose, error }`; `status` is
`idle`, `connecting`, `connected`, `reconnecting`, `offline` or `closed`. The client emits only two
local events: `connected` (`data: { socketId, reconnected }`) and `disconnected` (`data: { socketId,
code?, reason?, willRetry }`). Reconnect is always a fresh WebSocket with a new `socketId` and
resubscribed exact event names; events published during the gap are not replayed. The default retryable
close codes are `1000`, `1001`, `1006`, `1011`, `1012`, `1013` and `1014`, plus connection failures
before open; backoff starts at `reconnectDelay`, doubles, is capped at `reconnectMaxDelay` and adds
jitter. `close()` stops auto-retry but can be reopened with `connect()`; `dispose()` is terminal
layer cleanup. Heartbeat uses application control frames `{ efkit: "ws", action: "ping" | "pong" }`
and the `@efkit/messaging-ws` server answers pings with pongs. The client also observes
`online`/`offline`, `visibilitychange`, `pagehide` and `pageshow`.

Exact-name subscriptions send `{ efkit: "ws", action: "subscribe", pattern: name }` control frames
(and `unsubscribe` when the last listener leaves); names without a colon, such as `connected`, are
local. Every delivered `WsEvent` carries the CloudEvent attributes plus `name` (`<namespace>:<event>`).
In components, `useWs(token)` follows state and controls, `createChannelHook(token.channel)` from
the channel entrypoint subscribes to events, and `useWsEvent(token, name, handler)` is a shorthand
for one exact event. Hooks run handlers in the page environment; see the
[WebSocket docs](https://efkit-ts.github.io/efkit/ui/ws/) and the
[messaging-ws](../../messaging/messaging-ws/README.md) package for publishing and server-side
pattern matching.

## Server-sent events

Define `const Events = createSseClient({ url: "/events" })` from `@efkit/ui/sse` before browser
mount. The factory automatically registers its layer to listen to an `@Sse` endpoint with native `EventSource`.
Resolve `yield* Events` in the browser
environment and call `sse.on("message", handler)` for default events or pass an exact event name.
The callback receives a `MessageEvent<string>` with `data` and `lastEventId`. `on` returns the
unsubscribe function. Listeners using the same token share its connection. The client exposes `status`,
`connect()` and `close()`; page layer disposal releases the source. The token's `.channel` emits
each exact event name as a `MessageEvent<string>`; `createChannelHook(Events.channel)` subscribes
through the channel and opens or closes the native source with its listener lifecycle. Components
use `useSse` from `@efkit/ui-react/sse` or `@efkit/ui-ripple/sse` for status and controls and
`createChannelHook(Events.channel)` for events; `useSseEvent(Events, name, handler)` is a shorthand
for one exact event. See the [SSE guide](https://efkit-ts.github.io/efkit/ui/sse/).

## Forms

`createForm(schema, options?)` makes a form token for an Effect `Schema` or a Standard Schema v1.
The token holds only form-definition options (`mode`, `errors`); `initialValues` belongs to the
instance. `token.create({ initialValues, checks? })` creates the renderer-neutral instance used by
plain DOM code and tests; in a component, `useForm(token, { initialValues, checks? })` from
`@efkit/ui-react/form` or `@efkit/ui-ripple/form` creates and publishes it. The schema is the one validation
declaration: Effect `Schema.Struct` fields get derived required messages and field rules, `parse()`
runs the schema through Standard Schema v1 and yields the decoded output or fails with
`FormInvalid`, and `token.submitted` runs the active instance's `parse()` as an Effect.

```ts
import { createForm } from "@efkit/ui/form";
import { Schema } from "effect";

const Signup = Schema.Struct({
  email: Schema.NonEmptyString.pipe(Schema.annotateKey({ messageMissingKey: "Email is required" })),
  role: Schema.Literals(["member", "admin"]),
});

const SignupForm = createForm(Signup, { mode: "onBlur" });
const form = SignupForm.create({ initialValues: { email: "", role: "member" } });
```

Fields are addressed by JSON Pointer paths (`/email`, `/address/city`, `/addresses/0/zip`).
`form.field(path)` returns a cached `Field` with explicit accessors (`value`, `errors`, `edited`,
`dirty`, `setValue`, `reject`, `validate`) and `getProps(kind?, options?)` binders for controlled,
text inputs, checkbox, radio, file, hidden, textarea and select controls; `onBlur` calls
`field.validate()`. Form and context expose `values()`, `errors()`, `edited()`, `dirty()`,
`submitted()`, `setValue(path, value)`, `reject(errors)`, `rejectField(path, errors)` and
`validate()`. `form.setValues(patch)` deep-merges nested objects while replacing leaves and arrays.
No raw store snapshot is public; hooks subscribe to internal stores.

```ts
form.field("/email").getProps("input:email"); // native props with JSON Pointer name
form.field("/email").setValue("ada@example.com");
form.field("/email").validate();
form.setValues({ profile: { city: "Paris" } }); // nested partial update
form.reject({ email: "Email is already taken", profile: { city: ["City is required"] } });
form.rejectField("/email", "Email is already taken");
const data = await form.parse().promise(); // decoded output or FormInvalid
```

### Rendering errors

`form.field(path).errors()` returns `[]` when valid or the field's messages when invalid; rejected
errors show immediately and clear on the next change. Error display is application-owned: render
when `field.edited() || form.submitted()` (or another policy). `form.errors()` and
`context.errors()` return `{ path, errors }` entries; non-field schema issues and thrown validation
are returned in `FormInvalid.errors` with their pointer (`""` for root).

```tsx
import { useField, useFormContext } from "@efkit/ui-react/form";

function EmailField() {
  const { field } = useFormContext(SignupForm);
  const email = useField(SignupForm, "/email");
  return (
    <>
      <input
        {...field("/email").getProps("input:email")}
        aria-invalid={email._tag === "Invalid" || undefined}
      />
      {email._tag === "Invalid" ? <p role="alert">{email.errors[0]}</p> : null}
    </>
  );
}
```

### Selected fields and steps

`useFormContext(token, { fields? })` is the only public entry to a cached context view over the
root form; omitted `fields` returns the root view and `[]` selects no fields. Context resolution
stays internal to the hook. `field(path)` and `array(path)` resolve against the context's field
set and throw outside it; writes go through to the root form, `validate()` validates only its
active fields and `errors()` returns only its fields. `parse()` and `reset()` stay on `Form`.

```tsx
function AccountStep({ onNext }: { onNext: () => void }) {
  const account = useFormContext(CheckoutForm, { fields: ["/email", "/password"] });
  return (
    <fieldset>
      <input {...account.field("/email").getProps("input:email")} />
      <input {...account.field("/password").getProps("input:password")} />
      <button type="button" onClick={() => account.validate() && onNext()}>
        Next
      </button>
    </fieldset>
  );
}

function AddressStep() {
  const address = useFormContext(CheckoutForm, { fields: ["/address"] });
  return (
    <fieldset>
      <input {...address.field("/address/city").getProps("input")} />
      <input {...address.field("/address/zip").getProps("input")} />
    </fieldset>
  );
}
```

`account.values()` contains only `{ email, password }`; `account.errors()` returns only that
slice's errors; `account.field("/address/city")` throws outside the selected fields.

### Arrays and removed rows

`form.field(path)` recognizes when `path` names an array, from Effect Schema introspection when
available or from the current array value otherwise, and returns a `FormArrayField` extending
`Field`. It adds `path`, `at(index)`, `items(options?)`, `append(value)`, `remove(index)`,
`restore(index)`, `swap(a, b)` and `removed()`; `form.array(path)` remains as an alias.

```ts
const addresses = form.field("/addresses"); // or form.array("/addresses")
const row = addresses.at(0); // cached row view at /addresses/0
row.field("/addresses/0/zip");

addresses.items().map((row) => {
  row.field(`/addresses/${row.index}/zip`);
});

addresses.append({ street: "", zip: "" });
addresses.remove(0); // marks row 0 removed; position and index stay
addresses.restore(0); // active again
addresses.swap(0, 1); // swaps any two rows, including removed ones
addresses.removed(); // [{ path: "/addresses/0", value: ... }]
form.patch(); // { removed, appended, changed }
```

`remove(index)` marks the row pointer removed without splicing, aborts its checks, excludes its
fields from validation and errors, and omits it from `parse()` output; `restore(index)` clears the
mark; `append(value)` adds a row at the end; `swap(a, b)` exchanges values, removed and appended
flags, metadata and settled check state between any two rows. Whole-array `setValue` clears removed
and appended marks under the array path. `items()` returns active row views; pass
`includeRemoved: true` to include removed rows and read the row's reactive `removed` flag. Use
`row.index` for field paths when removed rows are skipped. `parse()` compacts active rows before
schema validation and maps schema issue pointers from compacted indices back to original row
pointers.

### Async checks

`UseFormOptions.checks` maps a JSON Pointer to a `FormCheckResult`: messages, a Promise, an Effect
or a generator yielding Effects/services. A check receives the field value and all values, returns
error messages (empty means valid), and in components runs in the page environment so it can use
page services. `token.create` runs checks in the core Effect runtime.

```ts
const form = SignupForm.create({
  initialValues: { email: "", name: "" },
  checks: {
    // Normal function: synchronous messages.
    "/name": (name) => (String(name).trim() === "" ? ["Name is required"] : []),
    // Async function: Promise of messages.
    "/email": async (email) =>
      (await isEmailTaken(String(email))) ? ["Email is already taken"] : [],
    // Generator: yields a page service and returns messages.
    "/emailGenerator": function* (email) {
      const users = yield* Users;
      return (yield* users.isEmailTaken(String(email))) ? ["Email is already taken"] : [];
    },
    // Effect: same contract when Effect composition is needed.
    "/emailEffect": (email) =>
      Effect.gen(function* () {
        const users = yield* Users;
        return (yield* users.isEmailTaken(String(email))) ? ["Email is already taken"] : [];
      }),
  },
});
```

While a check is pending the field is `Validating`; `validate()` returns `false` until it settles,
and `parse()` starts missing checks and awaits pending ones before validating. Only the latest
generation commits; stale results are ignored. Thrown or rejected checks map to a message
consistently.

### Submitting with Effect

`form.parse()` and `token.submitted` are lazy `FormEffect`s with `.promise()` for event handlers;
`yield* form.parse()` in an Effect generator yields parsed data or fails with the tagged
`FormInvalid` error carrying control `values` and `errors`. `FormNotReady` is the token-level
failure when no instance is active. The application owns the native `submit` event and calls
`event.preventDefault()` synchronously.
