import type { ErrorPageProps } from "@efkit/ui-platform";

export function ServerError({ status }: ErrorPageProps) @{
	<>
		<head>
			<title>Something went wrong</title>
		</head>
		<section class="error-page">
			<h1>{`${status}: something went wrong`}</h1>
			<p>The page could not be written. Try again in a moment.</p>
			<a href="/">Back to the home page</a>
		</section>
	</>
}
