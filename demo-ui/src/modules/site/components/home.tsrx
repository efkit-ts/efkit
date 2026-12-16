import { track } from "ripple";
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { theme } from "./theme.tsrx";

export function Home() @{
	const clicks = track(0);
	const click = useEffectCallback(function* () {
		clicks.value = clicks.value + 1;
	});
	<>
		<h1>demo-ui</h1>
		<p>Server-rendered by Efkit, then hydrated in the browser.</p>
		<p class="theme-note">A shared Ripple theme, <span class="accent">composed with Tailwind CSS</span>.</p>
		<button onClick={() => click()}>{`Clicked ${clicks.value} times`}</button>
		<style apply={theme} />
	</>
}
