import type { ReactNode } from "react";
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
} from "react-router";
import { site } from "../../shared/data";
import { LayoutCounter } from "./components/layout-counter";

export function loader() {
  return { siteName: site.name };
}

export const meta = () => [{ title: "Efkit UI Benchmark" }];

function RootShell({
  siteName,
  children,
}: {
  readonly siteName: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="app-shell" data-framework="react-router">
      <header className="site-header">
        <Link className="home-link" to="/">
          {siteName}
        </Link>
        <nav className="site-nav">
          <Link className="nav-users" to="/users">
            Users
          </Link>
          <Link className="nav-stream" to="/stream">
            Stream
          </Link>
          <Link className="nav-action" to="/action">
            Action
          </Link>
        </nav>
        <LayoutCounter />
      </header>
      <main className="site-main">{children}</main>
      <footer className="site-footer">{siteName}</footer>
    </div>
  );
}

export function Layout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const { siteName } = useLoaderData<typeof loader>();
  return (
    <RootShell siteName={siteName}>
      <Outlet />
    </RootShell>
  );
}

export function ErrorBoundary({ error }: { readonly error: unknown }) {
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <RootShell siteName={site.name}>
      <article className="page error-page">
        <h1 className="error-status">{notFound ? "Error 404" : "Error 500"}</h1>
        <p className="error-message">{notFound ? "Not Found" : "Server Error"}</p>
      </article>
    </RootShell>
  );
}
