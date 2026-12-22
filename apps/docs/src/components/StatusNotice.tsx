import { Info } from "lucide-react";
import { cn } from "../lib/utils";
import { Alert, AlertDescription } from "./ui/alert";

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
}: Readonly<Props>) {
  return (
    <Alert className={cn("border-border", className)} data-pagefind-ignore>
      <Info className="size-4 -translate-y-1" aria-hidden />
      <AlertDescription>
        {message}
        {sourceTag && <code>{sourceTag}</code>}
        {trailing}{" "}
        <a className="font-bold text-inherit underline" href={linkHref}>
          {linkLabel}
        </a>
        .
      </AlertDescription>
    </Alert>
  );
}
