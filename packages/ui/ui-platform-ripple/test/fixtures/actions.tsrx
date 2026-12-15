import { track } from "ripple";
import { useEffectCallback } from "@efkit/ui-platform-ripple";

module server {
	import { serviceKey } from "@efkit/core";
	import { CounterService } from "./counter-service";

	export function* stats() {
		const counter = yield* serviceKey(CounterService);
		return counter.describe();
	}

	export function* bump(delta) {
		const counter = yield* serviceKey(CounterService);
		return counter.bump(delta);
	}
}

import { bump } from server;

/** Module-level access to a server function: direct on the server, an RPC stub in the browser. */
export function press(delta) {
	return bump(delta);
}

export function CounterButton({ data }) @{
	const count = track(data);
	const increment = useEffectCallback(function* () {
		count.value = yield* bump(1);
	});
	<button class="count" onClick={() => increment()}>{count.value}</button>
}
