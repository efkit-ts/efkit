import { trackAsync } from "ripple";
import { useEffectStream } from "@efkit/ui-platform-ripple";
import { Stream, SubscriptionRef } from "effect";
import { live } from "./live";

/** Follows a stream of the environment: each element replaces the shown value. */
export function Live() @{
	@try {
		const value = trackAsync(
			useEffectStream(function* () {
				return Stream.ensuring(
					SubscriptionRef.changes(live.ref),
					live.closed(),
				);
			}),
		);
		<p class="live">{`value ${value.value}`}</p>
	} @pending {
		<p class="live">pending</p>
	} @catch (error) {
		<p class="live">{error.message}</p>
	}
}
