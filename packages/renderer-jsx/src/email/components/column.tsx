export type ColumnProps = Readonly<JSX.HtmlTableDataCellTag>;

export function Column(props: ColumnProps) {
  return <td {...props} />;
}
