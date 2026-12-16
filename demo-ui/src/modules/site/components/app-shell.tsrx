import { Fragment } from "ripple";
import Logo from "@assets/logo.svg";
import { head as assets } from "virtual:efkit/assets";

export function AppShell({ children }) @{
	<>
		<head>
			<meta charset="utf-8" />
			<meta name="viewport" content="width=device-width, initial-scale=1" />
			<title>demo-ui</title>
			<Fragment innerHTML={assets} />
		</head>
		<header>
			<a href="/"><Logo /> demo-ui</a>
			<nav>
				<a href="/">Home</a>
				<a href="/counter">Counter</a>
			</nav>
		</header>
		<main>{children}</main>
		<style>
			header {
				display: flex;
				justify-content: space-between;
				padding: 1rem;
				border-bottom: 1px solid #d8dce2;
			}
			nav a {
				margin-left: 1rem;
			}
			main {
				padding: 1rem;
			}
		</style>
	</>
}
