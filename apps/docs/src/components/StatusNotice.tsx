import { Alert } from "./ui/alert";

interface Props {
  className?: string;
  linkHref: string;
  linkLabel: string;
  message: string;
  sourceTag?: string;
  trailing?: string;
}

export default function StatusNotice({
  className,
  linkHref,
  linkLabel,
  message,
  sourceTag,
  trailing,
}: Props) {
  return (
    <Alert className={className} data-pagefind-ignore>
      {message}
      {sourceTag && <code>{sourceTag}</code>}
      {trailing}{" "}
      <a className="font-bold text-inherit underline" href={linkHref}>
        {linkLabel}
      </a>
      .
    </Alert>
  );
}
