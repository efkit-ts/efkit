import { trackAsync } from "ripple";
import { useEffectStream } from "@efkit/ui-platform-ripple";
import { visitors } from "../actions/visitors.actions";

/** The server renders the count it has; the browser then follows every visit, in any open page. */
export function Visitors() @{
	@try {
		const count = trackAsync(
			useEffectStream(function* () {
				return yield* visitors();
			}),
		);
		<p>{`Visit #${count.value} since the server started, followed live by every open page.`}</p>
	} @pending {
		<p>Counting visits</p>
	} @catch (error) {
		<p>{error.message}</p>
	}
}
