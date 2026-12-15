import { serviceKey } from "@efkit/core";
import { trackAsync } from "ripple";
import { useEffectQuery } from "@efkit/ui-platform-ripple";
import { DashboardService } from "./dashboard-service";

export function AppLayout({ children }) @{
	<div class="app">
		<h1>Users</h1>
		{children}
	</div>
}

export function UserLayout({ children }) @{
	<section class="users">
		<h2>Section</h2>
		{children}
	</section>
}

export function UserPage({ params, data, parents }) @{
	<article class="user">
		<h3>{data}</h3>
		<p class="section">{parents[0]}</p>
		<p class="id">{params.id}</p>
	</article>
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

export function DashboardPage({ data }) @{
	<>
		<DashboardStatus />
		<p class="data">{data}</p>
	</>
}
