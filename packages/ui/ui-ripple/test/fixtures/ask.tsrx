import type { DialogProps } from "@efkit/ui/dialog"

/** The application's own dialog: the message, and its two buttons. */
export function Ask({
	message,
	submitLabel,
	cancelLabel,
	onSubmit,
	onCancel,
}: DialogProps) @{
	<>
		<div class="ask">
			<p>{message}</p>
			<button class="ask-yes" onclick={() => onSubmit()}>
				{submitLabel}
			</button>
			<button class="ask-no" onclick={onCancel}>
				{cancelLabel}
			</button>
		</div>
	</>
}
