# @efkit/ui-react

[![npm](https://img.shields.io/npm/v/@efkit/ui-react/alpha)](https://www.npmjs.com/package/@efkit/ui-react)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-react)

`@efkit/ui-react` is the React variant of Efkit's UI features, with feature entrypoints `./dialog`, `./form`, `./store`, `./services`, `./auth`, `./phone-number` and `./password-strength`. It reads a store in a component with
`useStore`, resolves a page service with `useService`, follows a `SubscriptionRef` with
`useSubscriptionRef`, shows the dialogs of `@efkit/ui` with `DialogHost`, and follows a browser OIDC
auth context with `useAuth` from `@efkit/ui-react/auth`.

## Dialog

`useDialog()` returns `alert`, `confirm` and `prompt`, named as the browser's own are. Each is an
`Effect` that ends with the answer, with `promise()` for an event handler that awaits it. It
resolves the page's `DialogService` from the environment and falls back to the browser's own
dialogs when there is no page service; call it in component setup or render:

```tsx
import { useDialog } from "@efkit/ui-react/dialog";

export function DeleteButton({ onDelete }: { readonly onDelete: () => void }) {
  const { confirm } = useDialog();
  return (
    <button
      onClick={() =>
        void confirm("Delete this user?", { title: "Users" })
          .promise()
          .then((ok) => {
            if (ok) {
              onDelete();
            }
          })
      }
    >
      Delete
    </button>
  );
}
```

`DialogHost`, once in the root layout, draws each dialog in a portal over the page. It uses the
view in the dialog context, the `view` it is given, or the package's `DialogView` until the
application gives its own. The view is a React component: it draws `message`, `title` and
`defaultText`, labels its buttons `submitLabel` and `cancelLabel`, and calls `onSubmit(text?)` or
`onCancel()` to end the call that asked:

```tsx
import type { DialogProps } from "@efkit/ui-react/dialog";
import { DialogHost } from "@efkit/ui-react/dialog";

function ConfirmDialog({ message, submitLabel, cancelLabel, onSubmit, onCancel }: DialogProps) {
  return (
    <div className="confirm">
      <p>{message}</p>
      <button onClick={() => onSubmit()}>{submitLabel}</button>
      <button onClick={onCancel}>{cancelLabel}</button>
    </div>
  );
}

// The root layout: the view and what every dialog says, until it unmounts.
<DialogHost
  view={ConfirmDialog}
  options={{ title: "Confirm", submitLabel: "Yes", cancelLabel: "No" }}
/>;
```

`useRenderDialog(view, options)` sets the same view from a component and restores the previous
context on unmount. The browser Layer includes the page's `dialogLayer` automatically.

Until a host is mounted, the browser's own dialogs answer. Dialogs asked together wait in turn,
and a call that is interrupted closes its dialog.

## Auth

`@efkit/ui-react/auth` exports `useAuth(auth)`, which follows an `AuthContext` created by
`createAuth` from `@efkit/ui/auth` with `useStore`, starts it in a mount effect, and returns the
state and actions without a provider. Multiple components can call it for the same context because
`start()` is idempotent.

```tsx
import { useAuth } from "@efkit/ui-react/auth";
import { createAuth } from "@efkit/ui/auth";

const auth = createAuth();

export function Account() {
  const { state, signIn, signOut, accessToken } = useAuth(auth);

  if (state.status === "loading") return <p>Checking session...</p>;
  if (state.status !== "authenticated") {
    return (
      <>
        {state.error ? <p role="alert">{state.error.message}</p> : null}
        <button onClick={() => void signIn().promise()}>Sign in</button>
      </>
    );
  }
  return (
    <>
      <span>{String(state.user.profile.name ?? state.user.sub)}</span>
      <button onClick={() => void signOut().promise()}>Sign out</button>
      <button onClick={() => void accessToken().promise()}>Call API</button>
    </>
  );
}
```

The hook returns `{ state, refetch, signIn, signOut, renew, handleCallback, accessToken }`;
`refetch` delegates to `auth.start()`. `state` is reactive and never contains tokens. The entrypoint
re-exports the core auth APIs and types, including `createAuth`, `authHeaders`, `storageStore` and `AuthError`. `@efkit/ui/auth` is an optional peer entrypoint of
`@efkit/ui` backed by `oidc-client-ts`; `authHeaders(auth)` from that entrypoint adapts the context
to the header provider accepted by `@efkit/ui/http`.

## Form

`createForm` from `@efkit/ui` makes a form token with definition options such as `mode` and
`errors`; `initialValues` belongs to the instance. `useForm(token, { initialValues, checks? })`
creates and publishes one instance for the component, subscribes the component to its state, and
returns the form-level `Form`. `useFormContext(token, { fields? })` resolves a cached sub-context
for nested components, and `useField(token, path)` returns the derived `Validation.Field` state of
one field, without a provider:

```tsx
import { useField, useForm, useFormContext } from "@efkit/ui-react/form";
import { createForm } from "@efkit/ui/form";
import { Schema } from "effect";

const SignupForm = createForm(
  Schema.Struct({
    email: Schema.NonEmptyString.pipe(
      Schema.annotateKey({ messageMissingKey: "Email is required" }),
    ),
  }),
  { mode: "onBlur" },
);

export function SignupPage() {
  const form = useForm(SignupForm, { initialValues: { email: "" } });
  return (
    <form
      novalidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.parse().promise();
      }}
    >
      <EmailField />
    </form>
  );
}

function EmailField() {
  const { field } = useFormContext(SignupForm);
  const email = useField(SignupForm, "/email");
  return (
    <>
      <input {...field("/email").getProps("input:email")} />
      {email._tag === "Invalid" ? <p role="alert">{email.errors[0]}</p> : null}
    </>
  );
}
```

`useForm` subscribes the component so the prop getters read current state. `form.field(path)`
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

```tsx
const email = form.field("/email");
{
  form.field("/email").errors().length > 0 && form.submitted() ? (
    <p role="alert">{email.errors()[0]}</p>
  ) : null;
}
```

### Selected fields and steps

`useFormContext(token, { fields? })` is the only public entry to a cached context view; omitted
`fields` returns the root view and `[]` selects no fields. `field(path)` and `array(path)` throw
outside the selected fields; writes go through to the root form, `validate()` validates only its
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

### Arrays and removed rows

`form.field(path)` returns a `FormArrayField` when `path` names an array, from schema introspection
or the current array value. It adds `path`, `at(index)`, `items(options?)`, `append(value)`,
`remove(index)`, `restore(index)`, `swap(a, b)` and `removed()`; `form.array(path)` remains an
alias.

```tsx
function SignupPage() {
  const form = useForm(SignupForm, { initialValues: { addresses: [] } });
  const addresses = form.field("/addresses");
  return (
    <form>
      {addresses.items().map((row) => (
        <AddressRow key={row.index} index={row.index} />
      ))}
      <button type="button" onClick={() => addresses.append({ street: "", zip: "" })}>
        Add address
      </button>
    </form>
  );
}

function AddressRow({ index }: { index: number }) {
  const row = useFormContext(SignupForm, { fields: [`/addresses/${index}`] });
  return (
    <>
      <input {...row.field(`/addresses/${index}/street`).getProps("input")} />
      <input {...row.field(`/addresses/${index}/zip`).getProps("input")} />
    </>
  );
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

`@efkit/ui-react/phone-number` exports `usePhoneNumber(defaultValue?, options?)`, which keeps the
phone number in local component state and follows the lazily imported `libphonenumber-js`
module (an optional peer of `@efkit/ui`). Until the dynamic import resolves the input shows the
raw text and `valid()` is `false`; then it formats as you type with `AsYouType` and validates.

```tsx
import { usePhoneNumber } from "@efkit/ui-react/phone-number";

export function PhoneField() {
  const control = usePhoneNumber("901234567", {
    format: "E164",
    defaultCountry: "VN",
  });
  return (
    <>
      <select {...control.country().getProps()}>
        <option value="">Country</option>
        {control
          .country()
          .options()
          .map((country) => (
            <option key={country} value={country}>
              {country}
            </option>
          ))}
      </select>
      <input {...control.number().getProps()} />
      <p>{control.format()}</p>
      <p>{control.format("INTERNATIONAL")}</p>
      <p>{control.valid() ? "Valid" : "Invalid"}</p>
    </>
  );
}
```

`value()` returns `{ country, number }` with E.164 digits without the leading `+`; `format()`
defaults to the `format` option (`"E164"`) and accepts `"E164"`/`"E.164"`, `"INTERNATIONAL"`,
`"NATIONAL"` and `"RFC3966"`. `number()` and `country()` expose `value()`, `setValue()` and
`getProps()`. The entrypoint also re-exports `createPhoneNumberState`,
`createPhoneNumberControl` and `loadPhoneNumberLibrary` from `@efkit/ui/phone-number`.

## Password strength

`@efkit/ui-react/password-strength` exports `createPasswordStrength(options?)`, which compiles a
policy once and returns `usePasswordStrength(defaultValue?)`. The hook owns the password state and returns
`password()`, `setPassword()`, `input()`, `policy()`, `strength()`, `feedback()` and
`suggestions()`. Policy validation is synchronous; zxcvbn strength estimation is disabled by
default and loads dynamically only when enabled with `strength: { enabled: true }`.

```tsx
import { createPasswordStrength } from "@efkit/ui-react/password-strength";

const usePasswordStrength = createPasswordStrength({
  minLength: 12,
  upper: { enabled: true, exclude: "OI" },
  digit: { enabled: true },
  strength: { enabled: true },
});

export function PasswordField() {
  const control = usePasswordStrength();
  return (
    <>
      <input {...control.input().getProps()} />
      <progress max={4} value={control.strength().asNumber() ?? 0} />
      <p>{control.strength().label}</p>
    </>
  );
}
```

`usePasswordStrength("initial")` starts the internal state with a value. `control.password()`
reads it and `control.setPassword(password)` updates it. `input().getProps(overrides?)` returns
`type: "password"`, `value`, `onChange`, `onInput`, `autoComplete: "new-password"`,
`spellCheck: false`, `autoCapitalize: "none"` and `autoCorrect: "off"`; consumer overrides win.

Character rules are opt-in: omitted or `enabled: false` disables a category, and `min` defaults
to `1` when enabled. `strength()` reports `disabled`, `loading`, `ready` or `error` with score
`0`–`4`, label, `max: 4` and `asNumber()` (`undefined` unless ready). The entrypoint re-exports
the core policy, controller, evaluator, loader and types from `@efkit/ui/password-strength`.

## Store and services

`useStore(store)` gives a component a store's value and renders it again when the store changes.
The subscription lives as long as the component. `createStore(initial)` makes a writable store;
a store is any value with `get()` and `subscribe(listener)`.

`useService(token)` resolves an Effect `Context.Key` synchronously from the page environment, or
returns `undefined` when the page has no such service. `useSubscriptionRef(ref)` gives a component
a `SubscriptionRef`'s current value and renders it again when the reference changes; it subscribes
through the page environment and releases the subscription when the component unmounts.

```tsx
import { useStore } from "@efkit/ui-react/store";
import { createStore } from "@efkit/ui/store";

export const count = createStore(0);

export function Counter() {
  const value = useStore(count);
  return <button onClick={() => count.set(value + 1)}>{value}</button>;
}
```

The [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-react) asks
dialogs on `/dialog`. The
[Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui) has
the Components and Dialog pages.
