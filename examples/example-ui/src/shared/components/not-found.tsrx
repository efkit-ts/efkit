import type { ErrorPageProps } from "@efkit/ui-platform";

export function NotFound({ status, context }: ErrorPageProps) @{
	<>
		<head>
			<title>Page not found</title>
		</head>
		<section class="error-page">
			<h1>{`${status}: nothing here`}</h1>
			<p>{`No page answers ${new URL(context.url).pathname}.`}</p>
			<a href="/">Back to the home page</a>
		</section>
	</>
}
