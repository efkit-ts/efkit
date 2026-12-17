/** The count the slot's handler returned: each render of a page is one visit. */
export function Visitors({ data }) @{
	<p>{`Visit #${data} since the server started.`}</p>
}
