import type { PageProps } from "@efkit/ui-platform"
import { serviceKey } from "@efkit/core"
import { useDispatcher, useServerAction } from "@efkit/ui-platform-ripple"
import { track } from "ripple"
import { Bump } from "./bump.action"
import { CounterService } from "./counter-service"
import { Stats } from "./stats.action"
import { Touch } from "./touch.action"

/** Three calls of `useDispatcher` and one `useServerAction`, which the plugin compiles into server functions 0, 1, 2 and 3. */
export function CounterButton({ data }: PageProps<number>) @{
	const count = track(data)
	const bump = useDispatcher(Bump)
	const stats = useDispatcher(Stats)
	const touch = useDispatcher(Touch)
	const describe = useServerAction(function* (suffix) {
		"use server"
		const counter = yield* serviceKey(CounterService)
		return counter.describe() + suffix
	})
	<>
		<button
			class="count"
			onClick={async () => {
				count.value = await bump(new Bump({ delta: 1 }))
			}}
		>
			{count.value}
		</button>
		<button class="stats" onClick={() => stats(new Stats({}))}>
			stats
		</button>
		<button class="touch" onClick={() => touch(new Touch({}))}>
			touch
		</button>
		<button class="describe" onClick={() => describe("!")}>
			describe
		</button>
	</>
}
