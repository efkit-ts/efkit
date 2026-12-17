import { track } from "ripple";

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

export function PageA() @{
	<p class="page-a">a</p>
}

export function PageB() @{
	<p class="page-b">b</p>
}
