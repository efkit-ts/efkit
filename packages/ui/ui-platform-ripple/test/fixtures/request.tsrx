export function RequestFacts({ data }) @{
	<p class="load">{data}</p>
}

export function Boom() @{
	throw new Error("boom");
}

/** A page with a shell and what its handle() loaded. */
export function Late({ data }) @{
	<>
		<h1 class="shell">shell</h1>
		<p class="late">{data}</p>
	</>
}
