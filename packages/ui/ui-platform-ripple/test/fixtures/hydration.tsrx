import { track, trackAsync } from "ripple";
import { useEffectCallback, useEffectQuery } from "@efkit/ui-platform-ripple";
import { useRouter } from "@efkit/ui-platform-ripple/router";
import { Greeter } from "./greeter";

export function Greeting({ name }) @{
	@try {
		const text = trackAsync(
			useEffectQuery(function* () {
				const greeter = yield* Greeter;
				return greeter.hello(name);
			}),
		);
		<h1 class="greeting">{text.value}</h1>
	} @pending {
		<h1 class="greeting">pending</h1>
	} @catch (error) {
		<h1 class="greeting error">{error.message}</h1>
	}
}

export function HydrateLayout({ children }) @{
	<div class="hydrate"><nav>Hydrate</nav>{children}</div>
}

export function HydratePage({ data }) @{
	const count = track(data);
	const increment = useEffectCallback(function* () {
		count.value = count.value + 1;
		return count.value;
	});
	<>
		<Greeting name="world" />
		<button class="count" onClick={() => increment()}>{count.value}</button>
	</>
}

export function ErrorFixture({ status }) @{
	<p class="error-page">{`Error ${status}`}</p>
}

export function RouterOne() @{
	const router = useRouter();
	<>
		<p class="where">{`one ${router.url.pathname} ${router.params.id ?? "-"} ${router.query.get("tab") ?? "-"}`}</p>
		<a class="to-two" href="/two/7?tab=x">two</a>
		<a class="away" href="https://example.com/">away</a>
		<button class="go" onClick={() => router.navigate("/two/9")}>go</button>
	</>
}

export function RouterTwo() @{
	const router = useRouter();
	// Read while the page renders: the address a component sees as it starts, as a query's page header does.
	const address = globalThis.location.pathname;
	<>
		<p class="at">{address}</p>
		<button class="refresh" onClick={() => router.refresh()}>refresh</button>
		<button class="go-nine" onClick={() => router.navigate("/two/9")}>nine</button>
		<p class="where">{`two ${router.url.pathname} ${router.params.id ?? "-"} ${router.query.get("tab") ?? "-"}`}</p>
	</>
}

export function DataShell({ data, children }) @{
	<div class="shell" data-v={String(data)}>{children}</div>
}

export function NoticeHost({ slots, children }) @{
	<div class="host">{slots.Notice}{children}</div>
}

export function NoticeText() @{
	<p class="notice">from the slot</p>
}
