# @efkit/ui-ripple

[![npm](https://img.shields.io/npm/v/@efkit/ui-ripple/alpha)](https://www.npmjs.com/package/@efkit/ui-ripple)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-ripple)

`@efkit/ui-ripple` is the Ripple variant of Efkit's UI features, with feature entrypoints `./dialog`, `./form`, `./store`, `./services`, `./auth`, `./phone-number` and `./password-strength`. It reads a store in a component
with `useStore`, resolves a page service with `useService`, follows a `SubscriptionRef` with
`useSubscriptionRef`, shows the dialogs of `@efkit/ui` with `DialogHost`, and follows a browser OIDC
auth context with `useAuth` from `@efkit/ui-ripple/auth`.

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
view in the dialog context, the `view` it is given, or the package's `DialogView` until the
application gives its own. The view is a component: it draws `message`, `title` and `defaultText`,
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
context on unmount. The browser Layer includes the page's `dialogLayer` automatically.

Until a host is mounted, the browser's own dialogs answer. Dialogs asked together wait in turn,
and a call that is interrupted closes its dialog.

## Auth

`@efkit/ui-ripple/auth` exports `useAuth(auth)`, which reads an `AuthContext` created by
`createAuth` from `@efkit/ui/auth` into a tracked value, starts it in a Ripple effect, and returns
the state and actions without a provider. Templates read `state.value`; multiple components can
share one context because `start()` is idempotent.

```ts
import { useAuth } from "@efkit/ui-ripple/auth";
import { createAuth } from "@efkit/ui/auth";

const auth = createAuth();

export function Account() @{
	const { state, signIn, signOut, accessToken } = useAuth(auth);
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
`accessToken()`. The entrypoint re-exports the core auth APIs and types, including `createAuth`, `authHeaders`, `storageStore` and `AuthError`. `@efkit/ui/auth` is
an optional peer entrypoint of `@efkit/ui` backed by `oidc-client-ts`; `authHeaders(auth)` from that
entrypoint adapts the context to the header provider accepted by `@efkit/ui/http`.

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

## Phone number

`@efkit/ui-ripple/phone-number` exports `usePhoneNumber(defaultValue?, options?)`, which keeps the
phone number in tracked local state and follows the lazily imported `libphonenumber-js` module
(an optional peer of `@efkit/ui`). Until the dynamic import resolves the input shows the raw text
and `valid()` is `false`; then it formats as you type with `AsYouType` and validates.

```ts
import { usePhoneNumber } from "@efkit/ui-ripple/phone-number";

export function PhoneField() @{
	const control = usePhoneNumber("901234567", {
		format: "E164",
		defaultCountry: "VN",
	});
	<>
		<select {...control.country().getProps()}>
			<option value="">Country</option>
			@for (const country of control.country().options(); key country) {
				<option value={country}>{country}</option>
			}
		</select>
		<input {...control.number().getProps()} />
		<p>{control.format()}</p>
		<p>{control.format("INTERNATIONAL")}</p>
		<p>{control.valid() ? "Valid" : "Invalid"}</p>
	</>
}
```

`value()` returns `{ country, number }` with E.164 digits without the leading `+`; `format()`
defaults to the `format` option (`"E164"`) and accepts `"E164"`/`"E.164"`, `"INTERNATIONAL"`,
`"NATIONAL"` and `"RFC3966"`. `number()` and `country()` expose `value()`, `setValue()` and
`getProps()`. The entrypoint also re-exports `createPhoneNumberState`,
`createPhoneNumberControl` and `loadPhoneNumberLibrary` from `@efkit/ui/phone-number`.

## Password strength

`@efkit/ui-ripple/password-strength` exports `createPasswordStrength(options?)`, which compiles a
policy once and returns `usePasswordStrength(defaultValue?)`. The hook owns tracked password state and returns
`password()`, `setPassword()`, `input()`, `policy()`, `strength()`, `feedback()` and
`suggestions()`. Policy validation is synchronous; zxcvbn strength estimation
is disabled by default and loads dynamically only when enabled with `strength: { enabled: true }`.

```ts
import { createPasswordStrength } from "@efkit/ui-ripple/password-strength";

const usePasswordStrength = createPasswordStrength({
  minLength: 12,
  upper: { enabled: true, exclude: "OI" },
  digit: { enabled: true },
  strength: { enabled: true },
});

export function PasswordField() @{
  const control = usePasswordStrength();
  <>
    <input {...control.input().getProps()} />
    <progress max={4} value={control.strength().asNumber() ?? 0} />
    <p>{control.strength().label}</p>
  </>
}
```

`usePasswordStrength("initial")` starts the tracked state with a value. `control.password()`
reads it and `control.setPassword(password)` updates it. `input().getProps(overrides?)` returns
`type: "password"`, `value`, `onChange`, `onInput`, `autoComplete: "new-password"`,
`spellCheck: false`, `autoCapitalize: "none"` and `autoCorrect: "off"`; consumer overrides win.

Character rules are opt-in: omitted or `enabled: false` disables a category, and `min` defaults
to `1` when enabled. `strength()` reports `disabled`, `loading`, `ready` or `error` with score
`0`–`4`, label, `max: 4` and `asNumber()` (`undefined` unless ready). The entrypoint re-exports
the core policy, controller, evaluator, loader and types from `@efkit/ui/password-strength`.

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

The [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-ripple) asks
dialogs on `/dialog`. The
[Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui) has
the Components and Dialog pages.
