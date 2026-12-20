# @efkit/ui-ripple

[![npm](https://img.shields.io/npm/v/@efkit/ui-ripple/alpha)](https://www.npmjs.com/package/@efkit/ui-ripple)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-ripple)

`@efkit/ui-ripple` is the Ripple variant of Efkit's UI features. It gives a component an Effect
`Atom` with `useAtom`, and shows the dialogs of `@efkit/ui` with `DialogHost`.

Ripple compiles a component for the server and for the browser, so the package is published as its
sources: the application's Vite compiles the package's `.tsrx` as it does the application's own.

## Dialog

`useDialog()` returns `alert`, `confirm` and `prompt`, named as the browser's own are. Each is an
`Effect` that ends with the answer, with `promise()` for an event handler that awaits it:

```ts
import { useDialog } from "@efkit/ui-ripple";

const { confirm } = useDialog();

if (await confirm("Delete this user?", { title: "Users" }).promise()) {
  await removeUser();
}
```

`DialogHost`, once in the root layout, draws each dialog in a portal over the page: the package's
own dialog until the application gives its own with `renderDialog(view, options)`, once per
application. The view is a component: it draws `message`, `title` and `defaultText`, labels its
buttons `submitLabel` and `cancelLabel`, and calls `onSubmit(text?)` or `onCancel()` to end the
call that asked:

```ts
import type { DialogProps } from "@efkit/ui-ripple";
import { renderDialog } from "@efkit/ui-ripple";

export function ConfirmDialog({ message, submitLabel, cancelLabel, onSubmit, onCancel }: DialogProps) @{
	<div class="confirm">
		<p>{message}</p>
		<button onclick={() => onSubmit()}>{submitLabel}</button>
		<button onclick={onCancel}>{cancelLabel}</button>
	</div>
}

// Once per application: what shows a dialog, and what every dialog says.
renderDialog(ConfirmDialog, { title: "Confirm", submitLabel: "Yes", cancelLabel: "No" });
```

```ts
// The root layout.
<DialogHost />
```

Until the host is there, the browser's own dialogs answer. Dialogs asked together wait in turn,
and a call that is interrupted closes its dialog.

## Atom

`useAtom(registry, atom)` gives a component an Effect `Atom` (`effect/reactivity`): the
registry's value in a tracked value, which the registry's next write updates, so the template
that reads it renders again. The subscription lives as long as the component. `track` reads a
function as a getter, so an atom whose value is a function is read with `registry.get` instead.

```ts
import { useAtom } from "@efkit/ui-ripple";
import { Atom, AtomRegistry } from "effect/reactivity";

export const registry = AtomRegistry.make();
export const count = Atom.make(0);

export function Counter() @{
	const value = useAtom(registry, count);
	<button onclick={() => registry.update(count, (n) => n + 1)}>{value.value}</button>
}
```

The [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-ripple) asks
dialogs on `/dialog`. The
[Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui) has
the Dialog and Atom pages.
