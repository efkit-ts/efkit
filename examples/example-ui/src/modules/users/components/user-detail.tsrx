export function UserDetail({ data }) @{
	<>
		<article class="card" role="dialog">
			@if (data) {
				<>
					<h3>{data.name}</h3>
					<p>{`${data.role} · ${data.city}`}</p>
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
