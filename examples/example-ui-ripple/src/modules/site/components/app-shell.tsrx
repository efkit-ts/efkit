import "@assets/base.css"
import type { LayoutProps } from "@efkit/ui-platform"
import Logo from "@assets/logo.svg"
import { useRouter } from "@efkit/ui-platform-ripple/router"
import { href } from "@efkit/ui-platform/router"
import { DialogHost, DialogView } from "@efkit/ui-ripple/dialog"

/**
 * The shell every page renders inside. Its `<head>` holds the document's own tags; Efkit writes
 * the browser's script and stylesheets before them, whatever their names are in development or in
 * a build.
 */
export function AppShell({ children, slots }: LayoutProps<unknown, "visitors">) @{
	const router = useRouter()
	<>
		<head>
			<meta charset="utf-8" />
			<meta name="viewport" content="width=device-width, initial-scale=1" />
			<title>Efkit UI</title>
		</head>
		<div class="shell">
			<header>
				<a class="brand" href="/">
					<Logo />
					Efkit UI
				</a>
				<nav>
					<a href={href("/")} aria-current={router.isCurrent(href("/")) ? "page" : false}>
						Home
					</a>
					<a href={href("/users")} aria-current={router.isCurrent(href("/users")) ? "page" : false}>
						Users
					</a>
					<a
						href={href("/dashboard")}
						aria-current={router.isCurrent(href("/dashboard")) ? "page" : false}
					>
						Dashboard
					</a>
					<a
						href={href("/counter")}
						aria-current={router.isCurrent(href("/counter")) ? "page" : false}
					>
						Counter
					</a>
					<a
						href={href("/dialog")}
						aria-current={router.isCurrent(href("/dialog")) ? "page" : false}
					>
						Dialog
					</a>
				</nav>
			</header>
			<main>{children}</main>
			<DialogHost view={DialogView} />
			<footer>{slots.visitors}</footer>
		</div>
		<style>
			:global(body) {
				margin: 0;
				background: #f4f5f7;
				color: #1b1f24;
				font-family: system-ui, sans-serif;
			}
			.shell {
				max-width: 52rem;
				margin: 0 auto;
				padding: 0 1rem 2rem;
			}
			header {
				display: flex;
				align-items: baseline;
				justify-content: space-between;
				padding: 1.25rem 0;
				border-bottom: 1px solid #d8dce2;
			}
			.brand {
				font-weight: 700;
				font-size: 1.2rem;
				color: #1b1f24;
				text-decoration: none;
			}
			nav a {
				margin-left: 1.25rem;
				color: #3558c4;
				text-decoration: none;
			}
			nav a[aria-current="page"] {
				font-weight: 700;
			}
			nav a:hover {
				text-decoration: underline;
			}
			main {
				padding: 1.5rem 0;
			}
			footer {
				border-top: 1px solid #d8dce2;
				padding-top: 1rem;
				color: #5a6472;
				font-size: 0.9rem;
			}
		</style>
	</>
}
