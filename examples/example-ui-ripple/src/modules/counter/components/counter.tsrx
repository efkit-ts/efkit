import type { PageProps } from "@efkit/ui-platform"
import { useDispatcher } from "@efkit/ui-platform-ripple"
import { track } from "ripple"
import { Bump } from "../actions/bump.actions"

/** The count lives in a service on the server; each click is a server action, answered with the new count. */
export function Counter({ data }: PageProps<number>) @{
	const count = track(data)
	const bump = useDispatcher(Bump)
	<>
		<section class="counter">
			<h2>Server counter</h2>
			<p>The count lives in a service on the server; each click is a server action.</p>
			<div class="counter-actions">
				<button
					class="count"
					onclick={async () => (count.value = await bump(new Bump({ delta: 1 })))}
				>
					{count.value}
				</button>
				<button
					class="double"
					onclick={async () => (count.value = await bump(new Bump({ delta: count.value })))}
				>
					Double
				</button>
			</div>
		</section>
		<style>
			.counter {
				padding: 1.25rem;
				background: #fff;
				border: 1px solid #d8dce2;
				border-radius: 0.75rem;
			}
			h2 {
				margin: 0 0 0.5rem;
			}
			.counter-actions {
				display: flex;
				align-items: center;
				gap: 0.75rem;
				margin-top: 1rem;
			}
			.count {
				min-width: 6rem;
				padding: 0.75rem 1.25rem;
				border: 1px solid #d8dce2;
				border-radius: 0.75rem;
				background: #f4f5f7;
				color: #1b1f24;
				font-size: 2rem;
				font-weight: 700;
				font-variant-numeric: tabular-nums;
				cursor: pointer;
			}
			.count:hover {
				border-color: #3558c4;
			}
			.double {
				padding: 0.5rem 1rem;
				border: 1px solid #3558c4;
				border-radius: 0.5rem;
				background: #3558c4;
				color: #fff;
				font: inherit;
				font-weight: 600;
				cursor: pointer;
			}
			.double:hover {
				background: #2a46a0;
			}
		</style>
	</>
}
