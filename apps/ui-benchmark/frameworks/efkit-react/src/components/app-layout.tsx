import type { LayoutProps } from "@efkit/ui-platform-react";
import { LayoutCounter } from "./layout-counter.tsx";

export function AppLayout({ data, children }: LayoutProps) {
  return (
    <>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Efkit UI Benchmark</title>
      <div className="app-shell" data-framework="efkit-react">
        <header className="site-header">
          <a className="home-link" href="/">
            {String(data)}
          </a>
          <nav className="site-nav">
            <a className="nav-users" href="/users">
              Users
            </a>
            <a className="nav-stream" href="/stream">
              Stream
            </a>
            <a className="nav-action" href="/action">
              Action
            </a>
          </nav>
          <LayoutCounter />
        </header>
        <main className="site-main">{children}</main>
        <footer className="site-footer">{String(data)}</footer>
      </div>
    </>
  );
}
