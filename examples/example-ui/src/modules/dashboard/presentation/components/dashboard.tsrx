import { serviceKey } from "@efkit/core";
import { useEffectQuery } from "@efkit/ui-platform-ripple";
import { trackAsync } from "ripple";
import { DashboardService } from "../../application/services/dashboard.service.js";

/** The `@try` block is this component's one output: Ripple stamps the query it holds. */
function Stats() @{
	@try {
		const stats = trackAsync(
			useEffectQuery(function* () {
				const dashboard = yield* serviceKey(DashboardService);
				return dashboard.stats();
			}),
		);
		<dl>
			<dt>Uptime</dt>
			<dd>{`${stats.value.uptimeSeconds}s`}</dd>
			<dt>Node</dt>
			<dd>{stats.value.nodeVersion}</dd>
		</dl>
	} @pending {
		<p>Loading</p>
	} @catch (error) {
		<p>{error.message}</p>
	}
}

export function Dashboard({ context }) @{
	<>
		<section>
			<h2>Dashboard</h2>
			<p class="range">{`Range: ${context.query.range ?? 'day'} (from the request's query)`}</p>
			<Stats />
		</section>
		<style>
			h2 {
				margin: 0 0 0.5rem;
			}
			.range {
				color: #5a6472;
			}
		</style>
	</>
}
