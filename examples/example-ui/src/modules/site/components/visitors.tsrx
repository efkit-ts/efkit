import type { SlotProps } from "@efkit/ui-platform";
import { effect, track } from "ripple";
import { useDispatcher } from "@efkit/ui-platform-ripple";
import { Visits } from "../actions/visits.actions";

/** The server renders the count the slot's handler returned; the browser then follows every visit, in any open page. */
export function Visitors({ data }: SlotProps<number>) @{
	const visits = useDispatcher(Visits);
	const count = track(data);
	effect(() => {
		const abort = new AbortController();
		void (async () => {
			for await (const next of await visits(new Visits({}), { signal: abort.signal })) {
				count.value = next;
			}
		})().catch(() => {});
		return () => abort.abort();
	});
	<p>{`Visit #${count.value} since the server started, followed live by every open page.`}</p>
}
