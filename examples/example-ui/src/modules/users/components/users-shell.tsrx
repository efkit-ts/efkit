import type { LayoutProps } from "@efkit/ui-platform";

export function UsersShell({ data, children }: LayoutProps<{ total: number }>) @{
	<>
		<section class="users">
			<h2>
				Users
				<small>{`${data.total} in this section`}</small>
			</h2>
			{children}
		</section>
		<style>
			h2 {
				display: flex;
				align-items: baseline;
				gap: 0.75rem;
				margin: 0 0 1rem;
			}
			small {
				color: #5a6472;
				font-weight: 400;
				font-size: 0.85rem;
			}
		</style>
	</>
}
