import type { DialogContext, DialogProps } from "@efkit/ui";
import { dialogs, renderDialog } from "@efkit/ui";
import type { Component } from "ripple";
import { Portal, effect } from "ripple";
import { DialogView } from "./dialog.tsrx";
import { useStore } from "./use-store.js";

/** The render of `DialogHost`, which `dialog-host.ts` types. */
export function DialogHost() @{
	const shown = useStore(dialogs.shown);
	// The application gives a dialog once, before this renders: its context is read, not followed.
	const View = (dialogs.context.get() as DialogContext<Component<DialogProps>> | undefined)?.view ?? DialogView;
	// Until the application gives its own, this package's dialog is shown.
	effect(() => {
		if (!dialogs.context.get()) {
			return renderDialog(DialogView);
		}
	});
	<>
		{shown.value ? (
			<Portal target={document.body}>
				<{View} {...shown.value} />
			</Portal>
		) : null}
	</>
}
