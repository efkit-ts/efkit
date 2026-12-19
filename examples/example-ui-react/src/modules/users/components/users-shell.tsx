import type { LayoutProps } from "@efkit/ui-platform-react";

export function UsersShell({ data, children }: LayoutProps<{ total: number }>) {
  return (
    <section className="users">
      <h2>
        Users
        <small>{`${data.total} in this section`}</small>
      </h2>
      {children}
    </section>
  );
}
