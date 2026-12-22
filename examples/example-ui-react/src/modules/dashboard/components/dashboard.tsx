import type { PageRouteProps } from "@efkit/ui-platform-react";
import type { DashboardRoute } from "../routes/dashboard.routes.js";
import type { DashboardService } from "../services/dashboard.service.js";

type DashboardProps = PageRouteProps<
  typeof DashboardRoute.routes.Dashboard,
  ReturnType<DashboardService["stats"]>
>;

/** What the page's handler loaded is `data`; the route's query is `search`. */
export function Dashboard({ data, search }: DashboardProps) {
  return (
    <section>
      <h2>Dashboard</h2>
      <p className="range">{`Range: ${search.range} (from the request's query)`}</p>
      <dl className="stats">
        <dt>Uptime</dt>
        <dd>{`${data.uptimeSeconds}s`}</dd>
        <dt>Node</dt>
        <dd>{data.nodeVersion}</dd>
      </dl>
    </section>
  );
}
