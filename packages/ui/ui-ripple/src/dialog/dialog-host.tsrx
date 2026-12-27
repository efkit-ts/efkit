import type { DialogProps } from "@efkit/ui/dialog"
import type { Component } from "ripple"
import { DialogStore, shownDialog } from "@efkit/ui/dialog"
import { Portal, effect, track } from "ripple"
import type { DialogHostProps } from "./types.js"
import { useService } from "../services/use-service.js"
import { useSubscriptionRef } from "../services/use-subscription-ref.js"
import { dialogOptions } from "./dialog-options.js"
import { NativeDialog } from "./native-dialog.tsrx"

/** The render of `DialogHost`, which `dialog-host.ts` types. */
export function DialogHost({ view, options }: DialogHostProps) @{
	const service = useService(DialogStore)
	const state = useSubscriptionRef(service?.state)
	const title = options?.title
	const submitLabel = options?.submitLabel
	const cancelLabel = options?.cancelLabel
	effect(() => {
		if (!service) {
			return
		}
		if (view === undefined && service.state.value.context !== undefined) {
			return
		}
		return service.render(view ?? NativeDialog, dialogOptions(title, submitLabel, cancelLabel))
	})
	const shown = track(() => {
		const current = state.value
		return current && service ? shownDialog(service, current) : undefined
	})
	const View = track(
		() =>
			(state.value?.context?.view as Component<DialogProps> | undefined) ?? view ?? NativeDialog,
	)
	const target = typeof document === "undefined" ? undefined : document.body
	<>
		{shown.value && target ? (
			<Portal target={target}>
				<{View.value} {...shown.value} />
			</Portal>
		) : null}
	</>
}
