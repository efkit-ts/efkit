import type { PageProps } from "@efkit/ui-platform"
import { useDispatcher } from "@efkit/ui-platform-ripple"
import { trackAsync } from "ripple"
import { WhoAmI } from "./who-am-i.action"

export function RequestFacts({ data }: PageProps) @{
	<p class="load">{data}</p>
}

export function Boom() @{
	throw new Error("boom")
}

/** A page whose action settles after the shell: what a streamed render sends in a later chunk. */
export function Late() @{
	<>
		<h1 class="shell">shell</h1>
		<LateReader />
	</>
}

function LateReader() @{
	const who = useDispatcher(WhoAmI)
	@try {
		const user = trackAsync(() => {
			const abortController = new AbortController()
			return {
				promise: who(new WhoAmI({}), { signal: abortController.signal }),
				abortController,
			}
		})
		<p class="late">{user.value}</p>
	} @pending {
		<p class="late">waiting</p>
	}
}
