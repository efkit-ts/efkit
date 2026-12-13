export type HeadProps = Readonly<JSX.HtmlTag>;

export function Head(props: HeadProps) {
  return (
    <head {...props}>
      <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
      <meta name="x-apple-disable-message-reformatting" />
      {props.children}
    </head>
  );
}
