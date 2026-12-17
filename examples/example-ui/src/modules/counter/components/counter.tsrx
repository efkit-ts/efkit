import { track } from "ripple";
import type { PageProps } from "@efkit/ui-platform";
import { useDispatcher } from "@efkit/ui-platform-ripple";
import { Bump } from "../actions/bump.actions";

export function Counter({ data }: PageProps<number>) @{
	const count = track(data);
	const bump = useDispatcher(Bump);
	<>
		<h2>Server counter</h2>
		<p>The count lives in a service on the server; each click is a server action.</p>
		<button class="count" onClick={async () => { count.value = await bump(new Bump({ delta: 1 })); }}>{count.value}</button>
		<button class="double" onClick={async () => { count.value = await bump(new Bump({ delta: count.value })); }}>Double</button>
	</>
}
