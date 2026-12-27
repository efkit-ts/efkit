import type { DialogProps } from "@efkit/ui/dialog"
import { effect } from "ripple"

/** The default dialog render: uses the browser's own alert, confirm and prompt. */
export function NativeDialog({
	kind,
	message,
	defaultText,
	onSubmit,
	onCancel,
}: DialogProps) @{
	effect(() => {
		if (typeof window === "undefined") {
			return
		}
		if (kind === "alert") {
			window.alert(message)
			onSubmit()
		} else if (kind === "confirm") {
			if (window.confirm(message)) {
				onSubmit()
			} else {
				onCancel()
			}
		} else {
			const value = window.prompt(message, defaultText)
			if (value !== null) {
				onSubmit(value)
			} else {
				onCancel()
			}
		}
	})
	<> {null} </>
}
