import { track, trackAsync } from "ripple";
import { useEffectQuery } from "@efkit/ui-platform-ripple";
import { slowQuery } from "./slow-query";

/** A shell with state of its own: what a navigation must keep. */
export function Shell({ children }) @{
	const clicks = track(0);
	<div class="shell">
		<button class="count" onClick={() => clicks.value++}>{clicks.value}</button>
		{children}
	</div>
}

export function Section({ children }) @{
	<section class="section">{children}</section>
}

/** Mounts a query that acquires a resource; only unmounting ends it. */
export function PageA() @{
	@try {
		trackAsync(useEffectQuery(function* () {
			yield* slowQuery();
			return "a";
		}));
		<p class="page-a">a</p>
	} @pending {
		<p class="page-a">pending</p>
	}
}

export function PageB() @{
	<p class="page-b">b</p>
}
