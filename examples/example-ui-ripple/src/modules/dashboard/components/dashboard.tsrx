import type { PageRouteProps } from "@efkit/ui-platform";
import type { DashboardRoute } from "../routes/dashboard.routes.js";
import type { DashboardService } from "../services/dashboard.service.js";

type DashboardProps = PageRouteProps<
	typeof DashboardRoute.routes.Dashboard,
	ReturnType<DashboardService["stats"]>
>;

/** What the page's handler loaded is `data`; the route's query is `search`. */
export function Dashboard({ data, search }: DashboardProps) @{
	<>
		<section>
			<h2>Dashboard</h2>
			<p class="range">{`Range: ${search.range} (from the request's query)`}</p>
			<dl class="stats">
				<dt>Uptime</dt>
				<dd>{`${data.uptimeSeconds}s`}</dd>
				<dt>Node</dt>
				<dd>{data.nodeVersion}</dd>
			</dl>
		</section>
		<style>
			h2 {
				margin: 0 0 0.5rem;
			}
			.range {
				margin: 0;
				color: #5a6472;
			}
			.stats {
				display: grid;
				grid-template-columns: max-content 1fr;
				gap: 0.6rem 1.5rem;
				margin: 1rem 0 0;
				padding: 1.25rem 1.5rem;
				background: #fff;
				border: 1px solid #d8dce2;
				border-radius: 0.75rem;
			}
			dt {
				color: #5a6472;
			}
			dd {
				margin: 0;
				font-weight: 600;
				font-variant-numeric: tabular-nums;
			}
		</style>
	</>
}
