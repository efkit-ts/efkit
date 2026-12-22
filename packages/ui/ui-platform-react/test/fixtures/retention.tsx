import type { LayoutProps, PageProps, SlotProps } from "@efkit/ui-platform-react";
import { useRouter } from "@efkit/ui-platform-react/router";

/** How many times the layout and its slot rendered, so a test sees what a navigation rendered again. */
export const renders = { shell: 0, note: 0 };

/** A layout with a slot: the slot's data is part of what the layout was given. */
export function NoteShell({ children, slots }: LayoutProps<unknown, "Note">) {
  renders.shell += 1;
  return (
    <div className="note-shell">
      {slots.Note}
      {children}
    </div>
  );
}

export function Note({ data }: SlotProps) {
  renders.note += 1;
  return <i className="note">{String(data)}</i>;
}

export function NotePage(_props: PageProps) {
  const router = useRouter();
  return (
    <>
      <p className="path">{router.route?.pathname}</p>
      <a className="to-b" href="/note/b">
        b
      </a>
      <a className="to-c" href="/note/c">
        c
      </a>
    </>
  );
}
