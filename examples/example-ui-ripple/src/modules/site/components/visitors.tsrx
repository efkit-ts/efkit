import type { SlotProps } from "@efkit/ui-platform"
import { useDispatcher, useStream } from "@efkit/ui-platform-ripple"
import { Visits } from "../actions/visits.actions"

/** The server renders the count the slot's handler returned; the browser then follows every visit, in any open page. */
export function Visitors({ data }: SlotProps<number>) @{
	const visits = useDispatcher(Visits)
	const count = useStream((signal) => visits(new Visits({}), { signal }), { initial: data })
	<p>
		{count.error === undefined
			? `Visit #${count.value} since the server started, followed live by every open page.`
			: count.error instanceof Error
				? `Live updates failed: ${count.error.message}`
				: "Live updates failed"}
	</p>
}
