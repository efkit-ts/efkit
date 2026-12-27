import type { PageProps } from "@efkit/ui-platform"
import type { BenchmarkUser } from "../../../shared/data.js"

export function UsersPage({ data, context }: PageProps<readonly BenchmarkUser[]>) @{
	<article class="page users-page">
		<h1>Users</h1>
		<form class="filter-form" method="get" action="/users">
			<input class="filter-input" name="filter" />
			<button class="filter-button" type="submit">
				Filter
			</button>
		</form>
		<p class="filter-value">{context.query.filter ?? ""}</p>
		<ul class="users-list">
			@for (const user of data; key user.id) {
				<li>
					<a class="user-link" href={`/users/${user.id}`}>
						{user.name}
					</a>
				</li>
			}
		</ul>
	</article>
}
