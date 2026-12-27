import type { PageProps } from "@efkit/ui-platform"
import { useDispatcher } from "@efkit/ui-platform-ripple"
import { track } from "ripple"
import { Increment } from "../actions.js"

export function ActionPage({ data }: PageProps<number>) @{
	const count = track(data)
	const increment = useDispatcher(Increment)
	<article class="page action-page">
		<h1>Action</h1>
		<p class="count" data-count={count.value}>
			{count.value}
		</p>
		<button
			class="increment"
			onClick={async () => {
				count.value = await increment(new Increment({}))
			}}
		>
			Increment
		</button>
	</article>
}
