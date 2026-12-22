import type { PageProps } from "@efkit/ui-platform"
import type { UserDto } from "@shared/contracts/dtos/user.dto.js"
import { useRouter } from "@efkit/ui-platform-ripple/router"

export function UsersList({ data, slots }: PageProps<readonly UserDto[], "details">) @{
	const router = useRouter()
	<>
		<ul class="list">
			@for (const user of data; key user.id) {
				<li
					class={router.isCurrent("/users/:id", { params: { id: user.id } }) ? "current" : ""}
				>
					<a href={`/users/${user.id}`}>{user.name}</a>
					<span>{user.role}</span>
				</li>
			}
		</ul>
		@if (slots.details) {
			<div class="backdrop">{slots.details}</div>
		}
		<style>
			.list {
				list-style: none;
				padding: 0;
				margin: 0;
				display: grid;
				gap: 0.5rem;
			}
			.list li {
				display: flex;
				justify-content: space-between;
				padding: 0.8rem 1rem;
				background: white;
				border: 1px solid #d8dce2;
				border-radius: 0.6rem;
			}
			.list li.current {
				border-color: #3558c4;
				box-shadow: 0 0 0 2px #3558c433;
			}
			.list a {
				color: #3558c4;
				text-decoration: none;
				font-weight: 600;
			}
			.list span {
				color: #5a6472;
			}
			.backdrop {
				margin-top: 1rem;
			}
		</style>
	</>
}
