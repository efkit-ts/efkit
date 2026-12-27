import type { LayoutProps } from "@efkit/ui-platform"

export function UsersLayout({ data, children }: LayoutProps) @{
	<section class="users-layout" data-section={data}>
		<h2>{data}</h2>
		{children}
	</section>
}
