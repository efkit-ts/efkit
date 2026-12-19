import type { DialogContext, DialogProps } from "@efkit/ui";
import { dialogs, renderDialog } from "@efkit/ui";
import type { Component } from "ripple";
import { Portal, effect } from "ripple";
import { DialogView } from "./dialog.tsrx";
import { useAtom } from "./use-atom.js";

/** The render of `DialogHost`, which `dialog-host.ts` types. */
export function DialogHost() @{
	const { registry } = dialogs;
	const shown = useAtom(registry, dialogs.shown);
	// The application gives a dialog once, before this renders: its context is read, not followed.
	const View = (registry.get(dialogs.context) as DialogContext<Component<DialogProps>> | undefined)?.view ?? DialogView;
	// Until the application gives its own, this package's dialog is shown.
	effect(() => {
		if (!registry.get(dialogs.context)) {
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
