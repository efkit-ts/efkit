# @efkit/ui

[![npm](https://img.shields.io/npm/v/@efkit/ui/alpha)](https://www.npmjs.com/package/@efkit/ui)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui)

The dialogs, stores, forms, phone number control, password policy and optional strength
estimator, standalone event bus factory, optional browser OIDC auth context and optional HTTP
client, features of the browser that every component runtime shares, in one package. Each feature
has its own entrypoint: `./dialog`, `./form`, `./store`, `./event-bus`, and the optional
`./phone-number`, `./password-strength`, `./auth` and `./http`; the root barrel re-exports the
non-optional features. A dialog is one page-scoped `DialogService` provided by an Effect
`Layer`, keeps its queue and view context in one `SubscriptionRef`, and renders nothing: the
runtime's package, `@efkit/ui-ripple/dialog` or `@efkit/ui-react/dialog`, draws it with `DialogHost` or a
component of the application's own.

## Dialog

The page's dialog service is `DialogService`, provided once per page by `dialogLayer`. The browser
layers (`ReactBrowser.layer` and `RippleBrowser.layer`) include it; an application can also provide
it in its own Layer when it needs dialogs on the server or in a test. `dialogOf(service)` binds
`alert`, `confirm` and `prompt` to a service for plain code and tests; in a component, use
`useDialog()` from `@efkit/ui-react/dialog` or `@efkit/ui-ripple/dialog`, which resolves the page's service and
falls back to the browser's own dialogs when there is none:

```ts
import { DialogService, dialogOf } from "@efkit/ui/dialog";
import { Effect } from "effect";

const remove = Effect.gen(function* () {
  const service = yield* DialogService;
  const { alert, confirm, prompt } = dialogOf(service);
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

The service's `state` is a `SubscriptionRef<DialogState>` with the view context and the waiting
dialogs, oldest first. `service.render(view, options)` sets the view and what every dialog says,
and returns what restores the previous context when the view is still the same one.
`shownDialog(service, state)` derives the first waiting dialog's `DialogProps`, with the
`onSubmit` and `onCancel` that end the call that asked. A host subscribes to `state` with
`useSubscriptionRef` and draws the dialog in a portal over the page.

Dialogs asked together wait in turn, and a call that is interrupted closes its dialog. The
[UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-ripple) asks dialogs
on `/dialog`.

## Phone number

`@efkit/ui/phone-number` is the renderer-neutral phone number control behind `usePhoneNumber`
in the runtime packages. `createPhoneNumberState(defaultValue?, options?)` makes the local state
from a string or `{ country?, number? }`, and `createPhoneNumberControl(source, options?)` binds
`value()`, `format(format?)`, `valid()`, `number()` and `country()` to a source with `get()`,
`update(change)` and `library()`. `libphonenumber-js` is an optional peer dependency and is
loaded with a shared dynamic `import()` through `loadPhoneNumberLibrary()`; until it resolves the
control returns raw text and `valid()` is `false`. `number()` formats as you type with
`AsYouType` and `country().options()` lists the supported countries once loaded.

`value()` returns `{ country, number }` with the E.164 digits without the leading `+`; `format()`
accepts `"E164"`/`"E.164"`, `"INTERNATIONAL"`, `"NATIONAL"` and `"RFC3966"`.

## Password strength

`@efkit/ui/password-strength` holds the framework-independent policy and optional strength
estimator behind `createPasswordStrength` in the runtime packages.
`createPasswordPolicy(options?)` validates configuration once and returns a synchronous
`validate(password)` with rule names, booleans and messages. `createPasswordController(policy,
source)` builds `password()`, `setPassword()`, `input()` (native `getProps()` with `value`,
`onChange` and `onInput`), `policy()`, `strength()`, `feedback()` and `suggestions()` over a
source with `password()`, `setPassword()` and `strength()`, and
`createPasswordStrengthEvaluator(options)` runs lazy evaluation while ignoring stale async
results and unchanged passwords.

`strength` is disabled by default. When enabled with `strength: { enabled: true }` (or `true`),
`loadPasswordStrengthEstimator()` dynamically imports `@zxcvbn-ts/core`,
`@zxcvbn-ts/language-common` and `@zxcvbn-ts/language-en`, shares one initialization promise and
caches the initialized estimator; when disabled, zxcvbn and its dictionaries are never loaded.
The three zxcvbn packages are optional peer dependencies.

## Store

A store is a value a component or service reads with `get()` and follows with `subscribe(listener)`,
which returns the function that stops the subscription. A writable store adds `set(value)`.
`createStore(initial)` makes a writable store; `Store` and `WritableStore` are their types. The
variant packages read a store in a component with `useStore`.

`storageStore(storage, { prefix? })` adapts a Web Storage-compatible object to a `StateStore`
(`get`, `set`, `remove`, `getAllKeys`) and falls back to memory when storage is unavailable or
throws. It is exported from `@efkit/ui/store` (and the root barrel); `@efkit/ui/auth` re-exports it and uses it for its default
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

## Auth

The optional `@efkit/ui/auth` entrypoint wraps `oidc-client-ts` in a renderer-neutral context.
It is a read-only `Store<AuthState>` created by `createAuth(options?)`; actions return Effects with
`.promise()` for event handlers. `oidc-client-ts` is an optional peer dependency, so applications
that never import `@efkit/ui/auth` do not load it and the root entrypoint keeps its exports.

```ts
import { createAuth } from "@efkit/ui/auth";

// Zero config: authority and client ID default to location.origin.
const auth = createAuth();
await auth.discover().promise();
await auth.signIn({ returnTo: "/account?tab=1" }).promise();
const token = await auth.accessToken().promise(); // renews when expired or within 30s
```

Omit `metadata` to discover `${authority}/.well-known/openid-configuration` lazily, or supply
`metadata` (and optionally `signingKeys`) to skip discovery and JWKS requests. Supplied metadata
uses camelCase endpoints and is validated against the authority. The default redirect URI is the
current clean page, the default scope is `openid profile email`, silent renew is opt-in, and PKCE
and public clients are enforced: a client secret, `disablePkce: true`, or a response type other
than `code` fails with an `AuthError` (`code: "config"`).

`AuthState` holds only `{ status, user, error, returnTo? }`; tokens stay with `UserManager` and are
never written to the store. Read them through `accessToken()` on demand, or pass
`{ renewIfExpired: false }` for a raw read. `start()` is idempotent and loads the persisted user or
handles an OIDC callback URL; `handleCallback(url?)` processes a callback directly, cleans only
the OIDC response parameters from the address bar, and validates `returnTo` as a local path.
`signIn`, `signOut`, `renew`, `discover` and `accessToken` return `AuthEffect`s that fail with
`AuthError` and record the same error in state. On the server the state stays `loading` and
actions fail with `code: "unavailable"`.

`stateStore` defaults to `localStorage` with the `efkit.auth.` prefix and `userStore` to
`sessionStorage` with the same prefix, both through `storageStore` from `@efkit/ui/store`. Components use
`useAuth(auth)` from `@efkit/ui-react/auth` or `@efkit/ui-ripple/auth`; `authHeaders(auth)` adapts
the context to the generic header provider accepted by `@efkit/ui/http`.

## HTTP

The optional `@efkit/ui/http` entrypoint exports `createHttpClient`, a browser HTTP client over
Effect's `HttpClient` and `FetchHttpClient` with a hidden EventBus lifecycle. Typed requests take a
descriptor from `createApi` in `@efkit/utils` and return parsed data as an Effect with `.promise()`;
raw `request({})` and `get` return the raw `HttpClientResponse` without parsing or status mapping.
The client owns the default transport (or takes a configured `httpClient`), base URL, default
headers or header provider, timeout and default JSON parser.

```ts
import { authHeaders } from "@efkit/ui/auth";
import { createHttpClient } from "@efkit/ui/http";
import { createApi } from "@efkit/utils";

const api = createApi();
const http = createHttpClient({
  baseUrl: "https://api.example.com",
  headers: authHeaders(auth),
});

const order = await http.request(api.get("/orders/{id}", { id: "1" })).promise();
const response = await http.get("/health").promise();
await http.close();
```

A typed request accepts `{ schema }` (an Effect `Schema` or a parser function) or `{ parser }`; a
configured `parser` overrides the default JSON parser. `204`, `205`, content-length `0` and empty
bodies yield `undefined`; non-2xx responses fail with an `ApiError` (`_tag: "ApiError"`, `status`,
parsed `body`, live `response`). A header provider's headers win over request headers, which win
over client defaults; provider and parser failures propagate in the typed error union.
`authHeaders(auth)` from `@efkit/ui/auth` is the optional OIDC adapter; `@efkit/ui/http` has no
auth dependency. `close()` drains/closes the internal bus and releases the transport, and
`createHttpClient` reads no browser globals at module evaluation, so SSR loading is safe.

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
