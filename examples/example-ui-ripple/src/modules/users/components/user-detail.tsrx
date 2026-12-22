import type { PageProps } from "@efkit/ui-platform"
import type { UserDto } from "@shared/contracts/dtos/user.dto.js"
import { useDispatcher } from "@efkit/ui-platform-ripple"
import { track } from "ripple"
import { FindUser } from "../actions/find-user.actions"

export function UserDetail({ data }: PageProps<UserDto | undefined>) @{
	const findUser = useDispatcher(FindUser)
	const where = track("")
	<>
		<article class="card" role="dialog">
			@if (data) {
				<>
					<h3>{data.name}</h3>
					<p>{`${data.role} · ${data.city}`}</p>
					<button
						class="where"
						onClick={async () => {
							const found = await findUser(new FindUser({ id: data.id }))
							where.value = `${found.name} lives in ${found.city}`
						}}
					>
						Ask the server
					</button>
					<p class="answer">{where.value}</p>
				</>
			} @else {
				<>
					<h3>No such user</h3>
					<p>The page's own load found nobody with that id.</p>
				</>
			}
			<a href="/users">Close</a>
		</article>
		<style>
			.card {
				padding: 1.25rem;
				background: white;
				border: 1px solid #3558c4;
				border-radius: 0.75rem;
				box-shadow: 0 0.5rem 1.5rem #1b1f2420;
			}
			.card h3 {
				margin: 0 0 0.25rem;
			}
			.card p {
				margin: 0 0 0.75rem;
				color: #5a6472;
			}
			.card a {
				color: #3558c4;
				text-decoration: none;
			}
		</style>
	</>
}
