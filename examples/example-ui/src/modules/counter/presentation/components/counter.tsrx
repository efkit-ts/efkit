import { track } from "ripple";
import { serviceKey } from "@efkit/core";
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { CounterService } from "../../application/services/counter.service";
import { bump } from "../actions/bump.action";

export function Counter({ data }) @{
	const count = track(data);
	const increment = useEffectCallback(function* () {
		count.value = yield* bump(1);
	});
	const double = useEffectCallback(function* () {
		"use server";
		const counter = yield* serviceKey(CounterService);
		return counter.bump(counter.value);
	});
	<>
		<h2>Server counter</h2>
		<p>The count lives in a service on the server; each click is a server action.</p>
		<button class="count" onClick={() => increment()}>{count.value}</button>
		<button class="double" onClick={async () => { count.value = await double(); }}>Double</button>
	</>
}
