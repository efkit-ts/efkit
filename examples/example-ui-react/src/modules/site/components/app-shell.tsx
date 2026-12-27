import type { LayoutProps } from "@efkit/ui-platform-react";
import logo from "@assets/efkit-mark.svg?url";
import { href, useRouter } from "@efkit/ui-platform-react/router";
import { DialogHost, DialogView } from "@efkit/ui-react/dialog";

/**
 * The shell every page renders inside. React hoists the title and the meta tags into `<head>`;
 * Efkit adds the browser's script and stylesheets after them, whatever their names are in
 * development or in a build.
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
      <div className="shell">
        <header>
          <a className="brand" href="/">
            <img src={logo} alt="" width="28" height="28" /> Efkit UI
          </a>
          <nav>
            {link("/", "Home")}
            {link("/users", "Users")}
            {link("/dashboard", "Dashboard")}
            {link("/counter", "Counter")}
            {link("/dialog", "Dialog")}
          </nav>
        </header>
        <main>{children}</main>
        <footer>{slots.visitors}</footer>
        <DialogHost view={DialogView} />
      </div>
    </>
  );
}
