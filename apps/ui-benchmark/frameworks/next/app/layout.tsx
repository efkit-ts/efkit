import type { ReactNode } from "react";
import Link from "next/link";
import { site } from "../../shared/data";
import { LayoutCounter } from "./layout-counter";

export const dynamic = "force-dynamic";
export const metadata = { title: "Efkit UI Benchmark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="app-shell" data-framework="next">
          <header className="site-header">
            <Link className="home-link" href="/">
              {site.name}
            </Link>
            <nav className="site-nav">
              <Link className="nav-users" href="/users">
                Users
              </Link>
              <Link className="nav-stream" href="/stream">
                Stream
              </Link>
              <Link className="nav-action" href="/action">
                Action
              </Link>
            </nav>
            <LayoutCounter />
          </header>
          <main className="site-main">{children}</main>
          <footer className="site-footer">{site.name}</footer>
        </div>
      </body>
    </html>
  );
}
