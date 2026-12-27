import { track } from "ripple"

export function LayoutCounter() @{
	const count = track(0)
	<button class="layout-count" onClick={() => count.value++}>
		{`Layout: ${count.value}`}
	</button>
}
