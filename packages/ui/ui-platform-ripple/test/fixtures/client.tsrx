import { track, trackAsync } from "ripple";
import { useEffectCallback, useEffectQuery } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { Greeter } from "./greeter";
import { slowQuery } from "./slow-query";

export function Counter({ name }) @{
	const clicked = track(0);
	const increment = useEffectCallback(function* () {
		clicked.value = clicked.value + 1;
		return clicked.value;
	});
	@try {
		const greeting = trackAsync(
			useEffectQuery(function* () {
				const greeter = yield* Greeter;
				return greeter.hello(name);
			}),
		);
		<button class="counter" onClick={increment}>{greeting.value} #{clicked.value}</button>
	} @pending {
		<button class="counter">pending</button>
	} @catch (error) {
		<button class="counter error">{error.message}</button>
	}
}

/** Acquires a resource, then never settles: only unmounting ends it. */
export function Slow() @{
	@try {
		const never = trackAsync(
			useEffectQuery(function* () {
				yield* slowQuery();
				return yield* Effect.never;
			}),
		);
		<p class="slow">{never.value}</p>
	} @pending {
		<p class="slow">pending</p>
	}
}
