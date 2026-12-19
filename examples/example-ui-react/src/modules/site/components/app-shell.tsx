import type { LayoutProps } from "@efkit/ui-platform-react";
import logo from "@assets/efkit-mark.svg?url";
import { href, useRouter } from "@efkit/ui-platform-react/router";
import { scripts, styles } from "virtual:efkit/assets";

/**
 * The shell every page renders inside: it writes the document's head. React hoists the title, the
 * meta tags and the stylesheets into `<head>`; the browser's scripts and stylesheets are the
 * arrays of `virtual:efkit/assets`, which a layout that renders the whole document places itself.
 * The entry script is `async`, which makes React hoist it too and adopt the server's element when
 * it hydrates, instead of finding a script where it expects the page.
 */
export function AppShell({ children, slots }: LayoutProps<unknown, "visitors">) {
  const router = useRouter();
  const link = (path: string, label: string) => (
    <a href={href(path)} aria-current={router.isCurrent(href(path)) ? "page" : false}>
      {label}
    </a>
  );
  return (
    <>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Efkit UI</title>
      {styles.map((href) => (
        <link key={href} rel="stylesheet" href={href} precedence="default" />
      ))}
      {scripts.map((src) => (
        <script key={src} async type="module" src={src} />
      ))}
      <div className="shell">
        <header>
          <a className="brand" href="/">
            <img src={logo} alt="" width="28" height="28" />
            Efkit UI
          </a>
          <nav>
            {link("/", "Home")}
            {link("/users", "Users")}
            {link("/dashboard", "Dashboard")}
            {link("/counter", "Counter")}
          </nav>
        </header>
        <main>{children}</main>
        <footer>{slots.visitors}</footer>
      </div>
    </>
  );
}
