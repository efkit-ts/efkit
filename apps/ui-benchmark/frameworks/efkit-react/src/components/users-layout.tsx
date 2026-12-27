import type { LayoutProps } from "@efkit/ui-platform-react";

export function UsersLayout({ data, children }: LayoutProps) {
  return (
    <section className="users-layout" data-section={String(data)}>
      <h2>{String(data)}</h2>
      {children}
    </section>
  );
}
