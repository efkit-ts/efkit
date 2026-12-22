import type { LayoutProps, PageProps } from "@efkit/ui-platform"
import { useRouter } from "@efkit/ui-platform-ripple/router"
import { track } from "ripple"

/** A list with state of its own, and the slot page `detail` where it is on the route. */
export function ListHost({ data, slots }: PageProps<unknown, "detail">) @{
	const clicks = track(0)
	const router = useRouter()
	<div class="host">
		<button class="count" onClick={() => clicks.value++}>
			{clicks.value}
		</button>
		<p class="rows">{data}</p>
		<a class="to-two" href="/list/2">
			two
		</a>
		<button class="refresh" onClick={() => router.refresh()}>
			refresh
		</button>
		<span class="route">
			{JSON.stringify([
				router.route,
				router.isCurrent("/list"),
				router.isCurrent("/list", { exact: true }),
			])}
		</span>
		@if (slots.detail) {
			<div class="modal">{slots.detail}</div>
		}
	</div>
}

/** The slot page: its params and data change from one id to the next, its state stays. */
export function Detail({ data, params }: PageProps) @{
	const clicks = track(0)
	<article class="detail">
		<button class="detail-count" onClick={() => clicks.value++}>
			{clicks.value}
		</button>
		<span class="detail-id">{params.id}</span>
		<span class="detail-data">{data}</span>
		<a class="to-three" href="/list/3">
			three
		</a>
		<a class="close" href="/list">
			close
		</a>
	</article>
}

/** A layout that hosts a slot page: with no page on the route, its `children` is nothing. */
export function DialogShell({ children, slots }: LayoutProps<unknown, "dialog">) @{
	<div class="dialog-shell">
		<main class="main">{children}</main>
		@if (slots.dialog) {
			<div class="dialog">{slots.dialog}</div>
		}
	</div>
}

export function Dialog({ data }: PageProps) @{
	<p class="dialog-text">
		{data}
		<a class="dialog-close" href="/board">
			close
		</a>
	</p>
}

/** A page behind a dialog that a layout renders: it has state, and a link to open the dialog. */
export function BoardHost({ data }: PageProps) @{
	const clicks = track(0)
	<div class="board">
		<button class="board-count" onClick={() => clicks.value++}>
			{clicks.value}
		</button>
		<span class="board-rows">{data}</span>
		<a class="to-share" href="/board/share">
			share
		</a>
	</div>
}
