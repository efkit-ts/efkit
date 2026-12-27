import type { ErrorPageProps } from "@efkit/ui-platform"

export function NotFoundPage({ status }: ErrorPageProps) @{
	<article class="page error-page">
		<h1 class="error-status">{`Error ${status}`}</h1>
		<p class="error-message">Not Found</p>
	</article>
}

export function ServerErrorPage({ status }: ErrorPageProps) @{
	<article class="page error-page">
		<h1 class="error-status">{`Error ${status}`}</h1>
		<p class="error-message">Server Error</p>
	</article>
}

export function ErrorTrigger() @{
	<p>never rendered</p>
}
