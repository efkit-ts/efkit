import { trackAsync } from "ripple";
import { serviceKey } from "@efkit/core";
import { useEffectQuery } from "@efkit/ui-platform-ripple";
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
