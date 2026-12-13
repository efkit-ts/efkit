export type RowProps = Readonly<JSX.HtmlTableTag>;

export function Row(props: RowProps) {
  return (
    <table
      {...props}
      align="center"
      width="100%"
      border={0}
      cellpadding="0"
      cellspacing="0"
      role="presentation"
    >
      <tbody class="w-full">
        <tr class="w-full">{props.children}</tr>
      </tbody>
    </table>
  );
}
