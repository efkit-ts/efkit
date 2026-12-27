import { Stream } from "effect"
import { track } from "ripple"
import { useDispatcher } from "../../src/services/use-dispatcher.js"
import { useServerAction } from "../../src/services/use-server-action.js"
import { useStream } from "../../src/services/use-stream.js"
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
	const state = useStream((signal) => visits(new Ticks({}), { signal }), {
		initial: 0,
	})
	<p class="live">
		{state.error === undefined
			? `value ${state.value}`
			: state.error instanceof Error
				? state.error.message
				: "stream failed"}
	</p>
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

export function Failed() @{
	const state = useStream(
		async () => {
			throw new Error("stream failed")
		},
		{ initial: 0 },
	)
	<p class="live">
		{state.error === undefined
			? "pending"
			: state.error instanceof Error
				? `error: ${state.error.message}`
				: "error"}
	</p>
}

export function Restartable() @{
	const generation = track(0)
	const state = useStream(() => Stream.toAsyncIterable(live.changes()), {
		initial: generation.value,
		deps: () => [generation.value],
	})
	<button class="live" onClick={() => generation.value++}>
		{`generation ${generation.value}: value ${state.value}`}
	</button>
}
