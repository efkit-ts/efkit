import { Stream } from "effect"
import { trackAsync } from "ripple"
import { useDispatcher } from "../../src/services/use-dispatcher.js"
import { useServerAction } from "../../src/services/use-server-action.js"
import { live } from "./live"
import { Ticks } from "./ticks.action"

/** Follows what the server answers: each element replaces the shown value. */
export function Following({
	visits,
}: {
	readonly visits: (
		input: Ticks,
		options?: { readonly signal?: AbortSignal },
	) => Promise<AsyncIterable<number>>
}) @{
	@try {
		const value = trackAsync(() => {
			const abortController = new AbortController()
			return {
				promise: visits(new Ticks({}), { signal: abortController.signal }),
				abortController,
			}
		})
		<p class="live">{`value ${value.value}`}</p>
	} @pending {
		<p class="live">pending</p>
	} @catch (error) {
		<p class="live">{error instanceof Error ? error.message : String(error)}</p>
	}
}

/** `useDispatcher` with the send the plugin would compile: the answer is an Effect `Stream`, as on the server. */
export function Dispatched() @{
	const visits = useDispatcher(Ticks, () => live.changes())
	<Following {visits} />
}

/** `useServerAction` over the answer of the browser's request: an async iterable, which passes through. */
export function Requested() @{
	const request = useServerAction(async () => Stream.toAsyncIterable(live.changes()))
	const visits = () => request()
	<Following {visits} />
}
