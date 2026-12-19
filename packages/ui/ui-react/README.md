# @efkit/ui-react

[![npm](https://img.shields.io/npm/v/@efkit/ui-react/alpha)](https://www.npmjs.com/package/@efkit/ui-react)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-react)

`@efkit/ui-react` is the React variant of Efkit's UI features. It gives a component an Effect
`Atom` with `useAtom`, and shows the dialogs of `@efkit/ui` with `DialogHost`.

## Dialog

`useDialog()` returns `alert`, `confirm` and `prompt`, named as the browser's own are. Each is an
`Effect` that ends with the answer, with `promise()` for an event handler that awaits it:

```ts
import { useDialog } from "@efkit/ui-react";

const { confirm } = useDialog();

if (await confirm("Delete this user?", { title: "Users" }).promise()) {
  await removeUser();
}
```

`DialogHost`, once in the root layout, draws each dialog in a portal over the page: the package's
own dialog until the application gives its own with `renderDialog(view, options)`, once per
application. The view is a React component: it draws `message`, `title` and `defaultText`, labels
its buttons `submitLabel` and `cancelLabel`, and calls `onSubmit(text?)` or `onCancel()` to end the
call that asked:

```tsx
import type { DialogProps } from "@efkit/ui-react";
import { DialogHost, renderDialog } from "@efkit/ui-react";

function ConfirmDialog({ message, submitLabel, cancelLabel, onSubmit, onCancel }: DialogProps) {
  return (
    <div className="confirm">
      <p>{message}</p>
      <button onClick={() => onSubmit()}>{submitLabel}</button>
      <button onClick={onCancel}>{cancelLabel}</button>
    </div>
  );
}

// Once per application: what shows a dialog, and what every dialog says.
renderDialog(ConfirmDialog, { title: "Confirm", submitLabel: "Yes", cancelLabel: "No" });
```

```tsx
// The root layout.
<DialogHost />
```

Until the host is there, the browser's own dialogs answer. Dialogs asked together wait in turn,
and a call that is interrupted closes its dialog.

## Atom

`useAtom(registry, atom)` gives a component an Effect `Atom` (`effect/reactivity`): the
registry's value, which renders the component again when the registry writes the atom. The
subscription lives as long as the component.

```tsx
import { useAtom } from "@efkit/ui-react";
import { Atom, AtomRegistry } from "effect/reactivity";

export const registry = AtomRegistry.make();
export const count = Atom.make(0);

export function Counter() {
  const value = useAtom(registry, count);
  return <button onClick={() => registry.update(count, (n) => n + 1)}>{value}</button>;
}
```

The [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-react) asks
dialogs on `/dialog`. The
[Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui) has
the Dialog and Atom pages.
