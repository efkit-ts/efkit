import { trackAsync } from "ripple";
import { useDispatcher } from "@efkit/ui-platform-ripple";
import { live } from "./live";
import { Ticks } from "./ticks.action";

/** The first server function of this file is the call of `useDispatcher`, which the plugin compiles. */
export function Following() @{
	const ticks = useDispatcher(Ticks);
	@try {
		const value = trackAsync(() => {
			const abortController = new AbortController();
			return { promise: ticks(new Ticks({}), { signal: abortController.signal }), abortController };
		});
		<p class="live">{`value ${value.value}`}</p>
	} @pending {
		<p class="live">pending</p>
	} @catch (error) {
		<p class="live">{error.message}</p>
	}
}
