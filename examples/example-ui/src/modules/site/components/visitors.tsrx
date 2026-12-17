import { trackAsync } from "ripple";
import { useDispatcher } from "@efkit/ui-platform-ripple";
import { Visits } from "../actions/visits.actions";

/** The server renders the count it has; the browser then follows every visit, in any open page. */
export function Visitors() @{
	const visits = useDispatcher(Visits);
	@try {
		const count = trackAsync(() => {
			const abortController = new AbortController();
			return { promise: visits(new Visits({}), { signal: abortController.signal }), abortController };
		});
		<p>{`Visit #${count.value} since the server started, followed live by every open page.`}</p>
	} @pending {
		<p>Counting visits</p>
	} @catch (error) {
		<p>{error.message}</p>
	}
}
