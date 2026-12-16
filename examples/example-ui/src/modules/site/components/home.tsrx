import { track } from "ripple";
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { theme } from "./theme.tsrx";

export function Home() @{
	const clicks = track(0);
	const click = useEffectCallback(function* () {
		clicks.value = clicks.value + 1;
	});
	<>
		<button class="clicks mb-4 rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700" onClick={() => click()}>{`Clicked ${clicks.value} times in the browser`}</button>
		<p class="theme-note">A shared Ripple theme, <span class="accent">composed with Tailwind CSS</span>.</p>
		<ul class="tour">
			<li>
				<a href="/users">/users</a>
				<span>A section: a layout over <code>/users</code> with its own data, and a list page.</span>
			</li>
			<li>
				<a href="/users/2">/users/2</a>
				<span>The same page with an id: the list stays and a slot shows the detail over it.</span>
			</li>
			<li>
				<a href="/users/99">/users/99</a>
				<span>An id nobody has: the slot's own data says so.</span>
			</li>
			<li>
				<a href="/dashboard?range=week">/dashboard?range=week</a>
				<span>An Effect query run in the page's module scope, and the request's query as context.</span>
			</li>
		</ul>
		<style apply={theme}>
			.tour {
				list-style: none;
				padding: 0;
				margin: 0;
				display: grid;
				gap: 0.75rem;
			}
			.tour li {
				display: grid;
				gap: 0.15rem;
				padding: 0.9rem 1rem;
				background: white;
				border: 1px solid #d8dce2;
				border-radius: 0.6rem;
			}
			.tour a {
				font-weight: 600;
				color: #3558c4;
				text-decoration: none;
			}
			.tour span {
				color: #5a6472;
			}
		</style>
	</>
}
