import type { DialogProps } from "@efkit/ui/dialog"
import { track } from "ripple"

/** The render of `DialogView`, which `dialog.ts` types. */
export function DialogView({
	kind,
	message,
	title,
	defaultText,
	submitLabel,
	cancelLabel,
	onSubmit,
	onCancel,
}: DialogProps) @{
	const text = track(defaultText ?? "")
	const submit = () => onSubmit(kind === "prompt" ? text.value : undefined)
	const enter = (event: KeyboardEvent) => {
		if (event.key === "Enter") {
			submit()
		}
	}
	// Ripple does not act on `autofocus` for an element rendered in the browser.
	const focus = (node: HTMLElement | undefined) => node?.focus()
	<>
		<div class="efkit-dialog-backdrop">
			<div
				class="efkit-dialog"
				role="dialog"
				aria-modal="true"
				aria-labelledby="efkit-dialog-title"
				onkeydown={(event: KeyboardEvent) => event.key === "Escape" && onCancel()}
			>
				<h2 id="efkit-dialog-title">{title ?? kind}</h2>
				<p>{message}</p>
				{kind === "prompt" ? (
					<input
						class="efkit-dialog-input"
						aria-label={message}
						ref={focus}
						value={text.value}
						oninput={(event: Event & { readonly currentTarget: HTMLInputElement }) =>
							(text.value = event.currentTarget.value)
						}
						onfocus={(event: FocusEvent & { readonly currentTarget: HTMLInputElement }) =>
							event.currentTarget.select()
						}
						onkeydown={enter}
					/>
				) : null}
				<div class="efkit-dialog-actions">
					<button
						class="efkit-dialog-submit"
						ref={kind === "prompt" ? undefined : focus}
						onclick={submit}
					>
						{submitLabel}
					</button>
					{kind === "alert" ? null : (
						<button class="efkit-dialog-cancel" onclick={onCancel}>
							{cancelLabel}
						</button>
					)}
				</div>
			</div>
		</div>
		<style>
			.efkit-dialog-backdrop {
				position: fixed;
				inset: 0;
				z-index: 100;
				display: grid;
				place-items: center;
				background: rgb(27 31 36 / 0.45);
			}
			.efkit-dialog {
				min-width: 18rem;
				max-width: 24rem;
				padding: 1.25rem;
				border-radius: 0.5rem;
				background: #fff;
				color: #1b1f24;
				font-family: system-ui, sans-serif;
				box-shadow: 0 0.5rem 1.5rem rgb(27 31 36 / 0.25);
			}
			.efkit-dialog h2 {
				margin: 0 0 0.5rem;
				font-size: 1.1rem;
				text-transform: capitalize;
			}
			.efkit-dialog p {
				margin: 0;
			}
			.efkit-dialog-input {
				box-sizing: border-box;
				width: 100%;
				margin-top: 0.75rem;
				padding: 0.4rem 0.6rem;
				border: 1px solid #d8dce2;
				border-radius: 0.25rem;
				font: inherit;
			}
			.efkit-dialog-actions {
				display: flex;
				justify-content: flex-end;
				gap: 0.5rem;
				margin-top: 1rem;
			}
			.efkit-dialog button {
				padding: 0.4rem 0.9rem;
				border: 1px solid #d8dce2;
				border-radius: 0.25rem;
				background: #fff;
				color: inherit;
				font: inherit;
				cursor: pointer;
			}
			.efkit-dialog .efkit-dialog-submit {
				border-color: #3558c4;
				background: #3558c4;
				color: #fff;
			}
		</style>
	</>
}
