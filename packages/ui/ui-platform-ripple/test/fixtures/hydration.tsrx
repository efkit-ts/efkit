import { Schema } from "effect";
import { Route } from "effect/ui";
import { track, trackAsync } from "ripple";
import { useEffectCallback, useEffectQuery } from "@efkit/ui-platform-ripple";
import { href, useRouter } from "@efkit/ui-platform-ripple/router";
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

export const PeopleRoute = Route.union({
	Person: Route.make("/two/:id", { params: { id: Schema.NumberFromString } }),
});

export function RouterOne() @{
	const router = useRouter();
	<>
		<p class="where">{`one ${router.url.pathname} ${router.route?.params.id ?? "-"} ${router.url.searchParams.get("tab") ?? "-"}`}</p>
		<p class="current">{JSON.stringify([router.route, router.isCurrent(href("/one")), router.isCurrent(href("/")), router.isCurrent(href("/tw"))])}</p>
		<a class="to-two" href="/two/7?tab=x">two</a>
		<a class="away" href="https://example.com/">away</a>
		<button class="go" onClick={() => router.navigate(href("/two/:id", { id: 9 }))}>go</button>
		<button class="go-path" onClick={() => router.navigate("/two/:id", { params: { id: 7 }, query: { tab: "x" }, replace: true })}>go path</button>
		<button class="go-saved" onClick={() => router.navigate(localStorage.getItem("return-to") ?? "/one")}>go saved</button>
		<button class="go-route" onClick={() => router.navigate(PeopleRoute.Person, { params: { id: 7 } }, { replace: true })}>route</button>
	</>
}

export function RouterTwo() @{
	const router = useRouter();
	// Read while the page renders: the address a component sees as it starts, as a query's page header does.
	const address = globalThis.location.pathname;
	<>
		<p class="at">{address}</p>
		<button class="refresh" onClick={() => router.refresh()}>refresh</button>
		<button class="go-nine" onClick={() => router.navigate(href("/two/:id", { id: 9 }))}>nine</button>
		<p class="current">{JSON.stringify([router.route, router.isCurrent(href("/two")), router.isCurrent(href("/two/:id", { id: 7 })), router.isCurrent(href("/two/:id", { id: 9 })), router.isCurrent(PeopleRoute.routes.Person)])}</p>
		<p class="current-path">{JSON.stringify([router.isCurrent("/two/:id", { params: { id: 7 } }), router.isCurrent("/two/:id", { params: { id: 9 } })])}</p>
		<p class="where">{`two ${router.url.pathname} ${router.route?.params.id ?? "-"} ${router.url.searchParams.get("tab") ?? "-"}`}</p>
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

/** A layout with a slot: the slot's data is part of what the layout was given. */
export function NoteShell({ children, slots }) @{
	<div class="note-shell">
		{slots.Note}
		{children}
	</div>
}

export function Note({ data }) @{
	<i class="note">{String(data)}</i>
}

export function NotePage() @{
	const router = useRouter();
	<>
		<p class="path">{router.route.pathname}</p>
		<a class="to-b" href="/note/b">b</a>
		<a class="to-c" href="/note/c">c</a>
		<a class="to-off" href="/note/off">off</a>
		<button class="refresh" onClick={() => router.refresh()}>refresh</button>
	</>
}
