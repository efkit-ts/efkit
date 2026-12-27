import type { PageProps } from "@efkit/ui-platform"
import type { BenchmarkUser } from "../../../shared/data.js"

export function UserDetailPage({ data }: PageProps<BenchmarkUser | null>) @{
	<article class="page user-page">
		<h1 class="user-name">{data ? data.name : "Unknown user"}</h1>
		<p class="user-city">{data ? data.city : "Unknown city"}</p>
		<a class="back-link" href="/users">
			Back
		</a>
	</article>
}
