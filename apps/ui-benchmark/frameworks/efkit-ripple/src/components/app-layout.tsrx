import type { LayoutProps } from "@efkit/ui-platform"
import { LayoutCounter } from "./layout-counter.tsrx"

export function AppLayout({ data, children }: LayoutProps) @{
	<>
		<head>
			<meta charset="utf-8" />
			<meta name="viewport" content="width=device-width, initial-scale=1" />
			<title>Efkit UI Benchmark</title>
		</head>
		<div class="app-shell" data-framework="efkit-ripple">
			<header class="site-header">
				<a class="home-link" href="/">
					{data}
				</a>
				<nav class="site-nav">
					<a class="nav-users" href="/users">
						Users
					</a>
					<a class="nav-stream" href="/stream">
						Stream
					</a>
					<a class="nav-action" href="/action">
						Action
					</a>
				</nav>
				<LayoutCounter />
			</header>
			<main class="site-main">{children}</main>
			<footer class="site-footer">{data}</footer>
		</div>
	</>
}
