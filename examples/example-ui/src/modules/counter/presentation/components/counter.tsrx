import { track } from "ripple";
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { bump } from "../actions/bump.action";

export function Counter({ data }) @{
	const count = track(data);
	const increment = useEffectCallback(function* () {
		count.value = yield* bump(1);
	});
	<>
		<h2>Server counter</h2>
		<p>The count lives in a service on the server; each click is a server action.</p>
		<button class="count" onClick={() => increment()}>{count.value}</button>
	</>
}
