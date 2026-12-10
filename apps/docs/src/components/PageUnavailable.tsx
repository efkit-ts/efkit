import { useEffect, useState } from "react";
import { Alert } from "./ui/alert";

export default function PageUnavailable() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(new URL(globalThis.location.href).searchParams.has("page-unavailable"));
  }, []);

  return (
    <Alert id="page-unavailable" hidden={!visible} role="status">
      The page is not available in this version. You are viewing its index instead.
    </Alert>
  );
}
