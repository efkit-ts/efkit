import type { DialogContext, DialogProps } from "@efkit/ui";
import { dialogs, renderDialog } from "@efkit/ui";
import type { Component } from "ripple";
import { Portal, effect, track } from "ripple";
import { DialogView } from "./dialog.tsrx";

/** The render of `DialogHost`, which `dialog-host.ts` types. */
export function DialogHost() @{
	const shown = track(dialogs.shown.get());
	effect(() =>
		dialogs.shown.subscribe((next) => {
			shown.value = next;
		}),
	);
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
