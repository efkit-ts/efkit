# @efkit/ui-ripple

[![npm](https://img.shields.io/npm/v/@efkit/ui-ripple/alpha)](https://www.npmjs.com/package/@efkit/ui-ripple)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-ripple)

`@efkit/ui-ripple` is the Ripple variant of Efkit's UI features, with feature entrypoints `./dialog`, `./form`, `./store`, `./services`, `./channel`, `./oidc-client`, `./ws` and `./sse`. It reads a store in a component
with `useStore`, resolves a page service with `useService`, follows a `SubscriptionRef` with
`useSubscriptionRef`, shows the dialogs of `@efkit/ui` with `DialogHost`, follows a browser OIDC
auth service with `useAuth` from `@efkit/ui-ripple/oidc-client`, and follows and subscribes to a WebSocket
service with `useWs` and `useWsEvent` or `createChannelHook(token.channel)` from `@efkit/ui-ripple/ws`.

Ripple compiles a component for the server and for the browser, so the package is published as its
sources: the application's Vite compiles the package's `.tsrx` as it does the application's own.

## Dialog

`useDialog()` returns `alert`, `confirm` and `prompt`, named as the browser's own are. Each is an
`Effect` that ends with the answer, with `promise()` for an event handler that awaits it. It
resolves the page's `DialogService` from the environment and falls back to the browser's own
dialogs when there is no page service; call it in component setup:

```ts
import { useDialog } from "@efkit/ui-ripple/dialog";

const { confirm } = useDialog();

if (await confirm("Delete this user?", { title: "Users" }).promise()) {
  await removeUser();
}
```

`DialogHost`, once in the root layout, draws each dialog in a portal over the page. It uses the
view in the dialog context, the `view` it is given, or the browser's own dialogs (`NativeDialog`)
by default; pass `view={DialogView}` for the package's HTML dialog. The view is a component: it draws `message`, `title` and `defaultText`,
labels its buttons `submitLabel` and `cancelLabel`, and calls `onSubmit(text?)` or `onCancel()` to
end the call that asked:

```ts
import type { DialogProps } from "@efkit/ui-ripple/dialog";
import { DialogHost } from "@efkit/ui-ripple/dialog";

export function ConfirmDialog({ message, submitLabel, cancelLabel, onSubmit, onCancel }: DialogProps) @{
	<div class="confirm">
		<p>{message}</p>
		<button onclick={() => onSubmit()}>{submitLabel}</button>
		<button onclick={onCancel}>{cancelLabel}</button>
	</div>
}

// The root layout: the view and what every dialog says, until it unmounts.
<DialogHost
	view={ConfirmDialog}
	options={{ title: "Confirm", submitLabel: "Yes", cancelLabel: "No" }}
/>
```

`useRenderDialog(view, options)` sets the same view from a component and restores the previous
context on unmount. Provide `DialogService.layer()` in the browser Layer's `services`, for example `RippleBrowser.layer({ services: DialogService.layer() })`.

Until a host is mounted, the browser's own dialogs answer. Dialogs asked together wait in turn,
and a call that is interrupted closes its dialog.

## Auth

Declare a token with `createOidcClient(options?)` in a shared module imported before browser
mount. `useAuth(token)` follows that service's state in a tracked value and starts it in a
Ripple effect. Templates read `state.value`; multiple components can share the same token
because `start()` is idempotent.

```ts
import { createOidcClient, useAuth } from "@efkit/ui-ripple/oidc-client";

const AccountAuth = createOidcClient({ authority: "https://idp.example.com", clientId: "orders-web" });

export function Account() @{
	const { state, signIn, signOut, accessToken } = useAuth(AccountAuth);
	<>
		@if (state.value.status === "loading") {
			<p>Checking session...</p>
		} @else if (state.value.status === "authenticated" && state.value.user) {
			<>
				<span>{String(state.value.user.profile.name ?? state.value.user.sub)}</span>
				<button onclick={() => signOut().promise()}>Sign out</button>
				<button onclick={() => accessToken().promise()}>Call API</button>
			</>
		} @else {
			<>
				{state.value.error ? <p role="alert">{state.value.error.message}</p> : null}
				<button onclick={() => signIn().promise()}>Sign in</button>
			</>
		}
	</>
}
```

The hook returns `{ state, refetch, signIn, signOut, renew, handleCallback, accessToken }`;
`refetch` delegates to `auth.start()`. The tracked state never contains tokens; read them through
`accessToken()`. The token's `.channel` emits `state` (`AuthState`) and `error` (`AuthError`) events
for `createChannelHook(AccountAuth.channel)`. The entrypoint re-exports the core auth APIs and types, including
`createOidcClient`, `authHeaders`, `storageStore` and `AuthError`. `@efkit/ui/oidc-client` is an optional peer
entrypoint of `@efkit/ui` backed by `oidc-client-ts`; `authHeaders(auth)` from that entrypoint
adapts the resolved `Auth` service to the header provider accepted by `@efkit/ui/http`.

## WebSocket

`@efkit/ui-ripple/ws` exports `createWsClient` and the hooks `useWs(token)` and
`useWsEvent(token, name, handler)`. The token's `.channel` emits every event by its exact name, so
`createChannelHook(Products.channel)` is the same channel API used by standalone channels. Event
names are literal; keep a changing id in state and build the name (for example
`` `product_detail:${id}` ``) so the channel hook resubscribes when it changes.
Declare clients before browser mount; the factory registers each layer automatically.
Each browser environment owns its instances and cleanup. The layer opens nothing until a hook mounts or `connect()` is called.
The subscription hooks register the listener before
connecting, connect on mount, unsubscribe on unmount and run each handler in the page environment;
the handler may be synchronous, async, a generator yielding page services or an Effect.

```ts
import { track } from "ripple";
import { createChannelHook } from "@efkit/ui-ripple/channel";
import { createWsClient, useWs } from "@efkit/ui-ripple/ws";

export const Products = createWsClient({ url: "/products/ws" });
const useProductEvents = createChannelHook(Products.channel);

export function ProductUpdates({ id }: { readonly id: string }) @{
  const { state } = useWs(Products);
  const socketId = track<string | null>(null);
  const name = track("");

  useProductEvents("connected", (event) => {
    const data = event.data as { readonly socketId: string };
    socketId.value = data.socketId;
  });
  useProductEvents(`product_detail:${id}`, (event) => {
    name.value = (event.data as { name?: string }).name ?? "";
  });

  <p>{state.value.status} {socketId.value ?? "offline"} {name.value}</p>
}
```

`useWs(token)` returns `{ state, connect, close }`; `state` is a tracked `WsState` (`status`, `socketId`,
`retryAttempt`, `nextRetryAt`, `lastClose`, `error`). The client reconnects with a fresh socket and
resubscribes exact event names, uses `{ efkit: "ws", action: "ping" | "pong" }` control frames for heartbeat,
and emits local `connected` (`{ socketId, reconnected }`) and `disconnected` (`{ socketId, code?,
reason?, willRetry }`) events. The layer's finalizer disposes the client; `close()` is
reversible and `connect()` reopens it.

## Server-sent events

Create `const Events = createSseClient({ url: "/events" })` from `@efkit/ui-ripple/sse` before browser
mount; the factory registers its layer automatically. In a component, follow status and controls with
`useSse(Events)` and subscribe to events through `createChannelHook(Events.channel)` from
`@efkit/ui-ripple/channel`, using an exact name or `"message"`; `useSseEvent(Events, name, handler)` is
a shorthand for one exact event. The callback receives a native `MessageEvent<string>`; the hook
unsubscribes on unmount. Generator callbacks can `yield*` services from the browser layer.

```ts
import { createChannelHook } from "@efkit/ui-ripple/channel";
import { createSseClient, useSse } from "@efkit/ui-ripple/sse";

const Events = createSseClient({ url: "/events" });
const useEventSourceEvents = createChannelHook(Events.channel);

export function Updates() @{
  const { status } = useSse(Events);
  useEventSourceEvents("greeting", (event) => {
    // event: MessageEvent<string>
  });
  <span>{status.value}</span>
}
```

See the [SSE guide](https://efkit-ts.github.io/efkit/ui/sse/).

## Form

`createForm` from `@efkit/ui` makes a form token with definition options such as `mode` and
`errors`; `initialValues` belongs to the instance. `useForm(token, { initialValues, checks? })`
creates and publishes one instance for the component, subscribes the component to its state, and
returns the form-level `Form`. `useFormContext(token, { fields? })` resolves a cached sub-context
for nested components, and `useField(token, path)` returns the derived tracked `Validation.Field`
state of one field, without a provider:

```ts
import { createForm } from "@efkit/ui/form";
import { useField, useForm, useFormContext } from "@efkit/ui-ripple/form";
import { Schema } from "effect";

const SignupForm = createForm(
  Schema.Struct({
    email: Schema.NonEmptyString.pipe(
      Schema.annotateKey({ messageMissingKey: "Email is required" }),
    ),
  }),
  { mode: "onBlur" },
);

export function SignupPage() @{
  const form = useForm(SignupForm, { initialValues: { email: "" } });
  <form
    novalidate
    onsubmit={(event) => {
      event.preventDefault();
      void form.parse().promise();
    }}
  >
    <EmailField />
  </form>
}

function EmailField() @{
  const { field } = useFormContext(SignupForm);
  const email = useField(SignupForm, "/email");
  <>
    <input {...field("/email").getProps("input:email")} />
    {email.value._tag === "Invalid" ? <p role="alert">{email.value.errors[0]}</p> : null}
  </>
}
```

`useForm` subscribes the component so the prop getters read tracked state. `form.field(path)`
returns a cached field with explicit accessors (`value`, `errors`, `edited`, `dirty`, `setValue`,
`reject`, `validate`) and `getProps` binders; `onBlur` calls `field.validate()`. Field props cover
controlled components, text-like inputs, checkbox, radio, file, hidden, textarea and
select/select-multiple. Form and context expose `values()`, `errors()`, `edited()`, `dirty()`,
`submitted()`, `setValue(path, value)`, `reject(errors)`, `rejectField(path, errors)` and
`validate()`; `setValues(patch)` deep-merges nested objects while replacing leaves and arrays.

### Rendering errors

`form.field(path).errors()` returns `[]` when valid or the field's messages when invalid; rejected
errors show immediately and clear on the next change. Render errors when `field.edited() ||
form.submitted()` (or another policy). `form.errors()` and `context.errors()` return
`{ path, errors }` entries; non-field schema issues and thrown validation are returned in
`FormInvalid.errors` with their pointer (`""` for root).

```ts
const email = form.field("/email");
@if (form.field("/email").errors().length > 0 && form.submitted()) {
  <p role="alert">{email.errors()[0]}</p>
}
```

### Selected fields and steps

`useFormContext(token, { fields? })` is the only public entry to a cached context view; omitted
`fields` returns the root view and `[]` selects no fields. `field(path)` and `array(path)` throw
outside the selected fields; writes go through to the root form, `validate()` validates only its
active fields and `errors()` returns only its fields. `parse()` and `reset()` stay on `Form`.

```ts
function AccountStep({ onNext }: { onNext: () => void }) @{
  const account = useFormContext(CheckoutForm, { fields: ["/email", "/password"] });
  <fieldset>
    <input {...account.field("/email").getProps("input:email")} />
    <input {...account.field("/password").getProps("input:password")} />
    <button type="button" onclick={() => account.validate() && onNext()}>Next</button>
  </fieldset>
}

function AddressStep() @{
  const address = useFormContext(CheckoutForm, { fields: ["/address"] });
  <fieldset>
    <input {...address.field("/address/city").getProps("input")} />
    <input {...address.field("/address/zip").getProps("input")} />
  </fieldset>
}
```

### Arrays and removed rows

`form.field(path)` returns a `FormArrayField` when `path` names an array, from schema introspection
or the current array value. It adds `path`, `at(index)`, `items(options?)`, `append(value)`,
`remove(index)`, `restore(index)`, `swap(a, b)` and `removed()`; `form.array(path)` remains an
alias.

```ts
function SignupPage() @{
  const form = useForm(SignupForm, { initialValues: { addresses: [] } });
  const addresses = form.field("/addresses");
  <form>
    @for (const row of addresses.items(); key row.index) {
      <AddressRow index={row.index} />
    }
    <button type="button" onclick={() => addresses.append({ street: "", zip: "" })}>
      Add address
    </button>
  </form>
}

function AddressRow({ index }: { index: number }) @{
  const row = useFormContext(SignupForm, { fields: [`/addresses/${index}`] });
  <>
    <input {...row.field(`/addresses/${index}/street`).getProps("input")} />
    <input {...row.field(`/addresses/${index}/zip`).getProps("input")} />
  </>
}
```

`remove(index)` marks the row pointer removed without splicing, aborts its checks, excludes its
fields from validation and errors, and omits it from `parse()` output; `restore(index)` clears the
mark; `append(value)` adds a row; `swap(a, b)` exchanges values, removed and appended flags,
metadata and settled check state between any two rows. Whole-array `setValue` clears removed and
appended marks under the array path. `items()` returns active rows; pass `includeRemoved: true` to
show removed rows as disabled fields and read the row's reactive `removed` flag. `parse()` compacts
active rows and maps schema issue pointers back to original row pointers.

### Async checks

Pass `checks` to `useForm` for async field validation. A check maps a JSON Pointer to a
`FormCheckResult`: messages, a Promise, an Effect or a generator yielding Effects/services. It
receives the field value and all values, returns messages (empty means valid), and runs in the
page environment so it can use page services.

```ts
const form = useForm(SignupForm, {
  initialValues: { email: "", name: "" },
  checks: {
    "/name": (name) => (String(name).trim() === "" ? ["Name is required"] : []),
    "/email": async (email) =>
      (await isEmailTaken(String(email))) ? ["Email is already taken"] : [],
    "/emailGenerator": function* (email) {
      const users = yield* Users;
      return (yield* users.isEmailTaken(String(email))) ? ["Email is already taken"] : [];
    },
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
generation commits; thrown or rejected checks map to a message consistently.

`useStore(store)` gives a component a store's value in a tracked value, which the store's next write
updates, so the template that reads it renders again. The subscription lives as long as the
component. `createStore(initial)` makes a writable store; a store is any value with `get()` and
`subscribe(listener)`.

`useService(token)` resolves an Effect `Context.Key` synchronously from the page environment, or
returns `undefined` when the page has no such service. `useSubscriptionRef(ref)` gives a component
a `SubscriptionRef`'s current value in a tracked value and follows its changes; it subscribes
through the page environment and releases the subscription when the component unmounts.

```ts
import { createStore } from "@efkit/ui/store";
import { useStore } from "@efkit/ui-ripple/store";

export const count = createStore(0);

export function Counter() @{
	const value = useStore(count);
	<button onclick={() => count.set(value.value + 1)}>{value.value}</button>
}
```

## Channel

`createChannel<Events>(name, options?)` from `@efkit/ui/channel` declares a UI-only, cross-tab
message channel token; `createChannelHook(token)` from `@efkit/ui-ripple/channel` binds it to a
Ripple hook. Call the hook with a named event to receive that event's payload, or with `ALL_EVENTS`
to receive the discriminated `ChannelEvent<Events>` union. The subscription follows the
component's lifetime, keeps the latest handler without resubscribing, runs handlers in the page
environment, and aborts in-flight work on unmount.

```ts
import { ALL_EVENTS, createChannel, createChannelHook } from "@efkit/ui-ripple/channel";

type PaymentEvents = {
  completed: Payment;
  failed: PaymentError;
};

const PaymentNotification = createChannel<PaymentEvents>("payment");
const usePaymentEvents = createChannelHook(PaymentNotification);

export function PaymentStatus() @{
  usePaymentEvents("completed", (payment) => {
    // payment: Payment
  });
  usePaymentEvents("failed", (error) => {
    // error: PaymentError
  });
  usePaymentEvents(ALL_EVENTS, (event) => {
    // event: ChannelEvent<PaymentEvents>
  });
  <div />;
}
```

Emit with the resolved client from `useService(PaymentNotification)` or `yield* PaymentNotification`
in a generator or Effect; events reach listeners in the same tab and in other same-origin tabs.

The [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-ripple) asks
dialogs on `/dialog`. The
[Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui) has
the Components and Dialog pages.
