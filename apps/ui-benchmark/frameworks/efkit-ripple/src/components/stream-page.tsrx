import { useDispatcher } from "@efkit/ui-platform-ripple"
import { trackAsync } from "ripple"
import { Late } from "../actions.js"

export function StreamPage() @{
	<article class="page stream-page">
		<h1>Stream</h1>
		<p class="shell">shell</p>
		<LateReader />
	</article>
}

function LateReader() @{
	const late = useDispatcher(Late)
	@try {
		const result = trackAsync(() => {
			const abortController = new AbortController()
			return {
				promise: late(new Late({}), { signal: abortController.signal }),
				abortController,
			}
		})
		<p class="late">{result.value}</p>
	} @pending {
		<p class="pending">pending</p>
	}
}
