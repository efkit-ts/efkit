import { serviceKey } from "@efkit/core";
import { track, trackAsync } from "ripple";
import { useEffectCallback, useEffectQuery } from "@efkit/ui-platform-ripple";
import { DashboardService } from "./dashboard-service";

export function AppLayout({ data, children, slots }) @{
	<div class="app">
		<h1>Users {data}</h1>
		{slots.MottoSlot}
		{children}
	</div>
}

export function UserLayout({ data, children }) @{
	<section class="users">
		<h2>{data}</h2>
		{children}
	</section>
}

export function UserPage({ params, data, parents, context, slots }) @{
	<article class="user">
		<h3>{data}</h3>
		<p class="section">{parents[1]}</p>
		<p class="id">{params.id}</p>
		<p class="query">{context.query.q}</p>
		{slots.UserDetailSlot}
	</article>
}

/** The detail, shown by the list page as a slot when its route has an id. */
export function UserDetail({ data }) @{
	<div class="modal">{data}</div>
}

/** The `@try` block is this component's one output: a fragment around it would re-run the query. */
export function DashboardStatus() @{
	@try {
		const status = trackAsync(
			useEffectQuery(function* () {
				const dashboard = yield* serviceKey(DashboardService);
				return dashboard.status();
			}),
		);
		<p class="status">{status.value}</p>
	} @pending {
		<p class="status">pending</p>
	} @catch (error) {
		<p class="status error">{error.message}</p>
	}
}

export function DashboardPage({ data, context }) @{
	<>
		<main class="data">{data}</main>
		<DashboardStatus />
		<p class="path">{context.url}</p>
	</>
}
