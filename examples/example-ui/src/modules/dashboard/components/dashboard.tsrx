/** What the page's handler loaded is `data`; the route's query is `search`. */
export function Dashboard({ data, search }) @{
	<>
		<section>
			<h2>Dashboard</h2>
			<p class="range">{`Range: ${search.range} (from the request's query)`}</p>
			<dl>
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
				color: #5a6472;
			}
		</style>
	</>
}
