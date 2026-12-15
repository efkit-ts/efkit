import { trackAsync } from "ripple";
import { serviceKey } from "@efkit/core";
import { useEffectQuery } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { RequestUser } from "./request-user";

export function RequestFacts({ data }) @{
	<>
		<p class="load">{data}</p>
		<RequestReader />
	</>
}

function RequestReader() @{
	@try {
		const user = trackAsync(
			useEffectQuery(function* () {
				const current = yield* serviceKey(RequestUser);
				return `hook:user-${current.id}`;
			}),
		);
		<p class="hook">{user.value}</p>
	} @pending {
		<p class="hook">pending</p>
	}
}

export function Boom() @{
	throw new Error("boom");
}

/** A page whose query settles after the shell: what a streamed render sends in a later chunk. */
export function Late() @{
	<>
		<h1 class="shell">shell</h1>
		<LateReader />
	</>
}

function LateReader() @{
	@try {
		const user = trackAsync(
			useEffectQuery(function* () {
				const current = yield* serviceKey(RequestUser);
				yield* Effect.sleep(150);
				return `late:user-${current.id}`;
			}),
		);
		<p class="late">{user.value}</p>
	} @pending {
		<p class="late">waiting</p>
	}
}
