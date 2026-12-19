# @efkit/ui

[![npm](https://img.shields.io/npm/v/@efkit/ui/alpha)](https://www.npmjs.com/package/@efkit/ui)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui)

The dialogs, a feature for the browser that every component runtime shares, in one package.
A dialog keeps its state in an Effect `Atom`, answers with an `Effect`, and renders nothing: the
runtime's package draws it, `@efkit/ui-ripple` or `@efkit/ui-react`, with its `DialogHost`, or a
component of the application's own.

## Dialog

`useDialog()` returns `alert`, `confirm` and `prompt`, named as the browser's own are. Each is an
`Effect` that ends with the answer, so a dialog is asked where any other Effect is:

```ts
import { useDialog } from "@efkit/ui";
import { Effect } from "effect";

const { alert, confirm, prompt } = useDialog();

const remove = Effect.gen(function* () {
  if (!(yield* confirm("Delete this user?", { title: "Users" }))) {
    return;
  }
  yield* Effect.promise(() => removeUser());
  yield* alert("Deleted");
  const name = yield* prompt("Name the replacement?", { defaultText: "Ada" }); // string | null
  return name;
});
```

Each also has `promise()`, for an event handler that awaits it instead of running an Effect:

```ts
if (await confirm("Delete this user?").promise()) {
  await removeUser();
}
```

Until a component says otherwise, the browser's own dialogs answer. `renderDialog(view, options)`,
once per application, keeps `view` and `options` in an Effect `Atom`, the context. A host reads the
context and draws each dialog from `dialogs.shown`, in a portal over the page:

```ts
import { renderDialog } from "@efkit/ui";
import { Modal } from "./modal.tsx";

// Once per application: what shows a dialog, and what every dialog says.
renderDialog(Modal, { submitLabel: "Yes", cancelLabel: "No" });
```

`dialogs.registry` is the `AtomRegistry` that holds the dialogs' state: `dialogs.context` is what
`renderDialog` was given, and `dialogs.shown` the dialog waiting for its answer, with the
`onSubmit` and `onCancel` that end the call that asked for it. A host reads them with the
variant's `useAtom`: `DialogHost` of `@efkit/ui-ripple` or `@efkit/ui-react`, which export
everything on this page beside their own dialog, and give that dialog until `renderDialog` is
called. The [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-ripple)
asks dialogs on `/dialog`.

Dialogs asked together wait in turn, and a call that is interrupted closes its dialog.

## Forms

A form API on `Atom` and `Schema` is planned.
