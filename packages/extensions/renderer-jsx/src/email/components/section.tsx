export type SectionProps = Readonly<JSX.HtmlTableDataCellTag>;

/** A full-width presentation table whose single cell receives the props. */
export function Section({ class: className, ...props }: SectionProps) {
  return (
    <table
      align="center"
      width="100%"
      border={0}
      cellpadding="0"
      cellspacing="0"
      role="presentation"
    >
      <tbody>
        <tr>
          <td {...props} class={className} />
        </tr>
      </tbody>
    </table>
  );
}
