import { useDialog } from "@efkit/ui-ripple/dialog"
import { track } from "ripple"
import { askInTurn } from "../hooks/ask-in-turn.hooks.js"

/**
 * The three dialogs of `useDialog()`, each an Effect that ends with the answer. An event handler
 * awaits its `promise()`; the last button asks two in turn from one Effect. The root layout's
 * `DialogHost` shows them.
 */
export function DialogDemo() @{
	const { alert, confirm, prompt } = useDialog()
	const answer = track("")
	const say = (text: string) => {
		answer.value = text
	}
	<>
		<section>
			<h1>Dialogs</h1>
			<p>
				`useDialog()` returns `alert`, `confirm` and `prompt`; the root layout's `DialogHost` shows
				them.
			</p>
			<div class="asks">
				<button
					class="ask-alert"
					onclick={() =>
						void alert("Saved for later")
							.promise()
							.then(() => say("The alert was dismissed."))
					}
				>
					Alert
				</button>
				<button
					class="ask-confirm"
					onclick={() =>
						void confirm("Delete this draft?")
							.promise()
							.then((ok) => say(ok ? "Confirmed." : "Cancelled."))
					}
				>
					Confirm
				</button>
				<button
					class="ask-prompt"
					onclick={() =>
						void prompt("Name the draft?", { defaultText: "Untitled" })
							.promise()
							.then((name) => say(name === null ? "Cancelled." : `Named "${name}".`))
					}
				>
					Prompt
				</button>
				<button
					class="ask-sequence"
					onclick={() =>
						void askInTurn({ alert, confirm }).then((ok) => say(ok ? "Continued." : "Stopped."))
					}
				>
					In an Effect
				</button>
			</div>
			<p class="dialog-answer">{answer.value}</p>
		</section>
		<style>
			.asks {
				display: flex;
				flex-wrap: wrap;
				gap: 0.5rem;
				margin-top: 1rem;
			}
			.asks button {
				padding: 0.45rem 0.9rem;
				border: 1px solid #3558c4;
				border-radius: 0.5rem;
				background: #fff;
				color: #3558c4;
				font: inherit;
				font-weight: 600;
				cursor: pointer;
			}
			.asks button:hover {
				background: rgb(53 88 196 / 0.08);
			}
			.dialog-answer {
				min-height: 1.5em;
				margin: 1rem 0 0;
				color: #3558c4;
				font-weight: 600;
			}
		</style>
	</>
}
