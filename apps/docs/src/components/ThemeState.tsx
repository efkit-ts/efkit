import { useEffect } from "react";

type Theme = "auto" | "dark" | "light";

const themeEvent = "efkit-theme-change";

function preference(): Theme {
  const stored = localStorage.getItem("starlight-theme");
  return stored === "light" || stored === "dark" ? stored : "auto";
}

export default function ThemeState() {
  useEffect(() => {
    const media =
      typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined;
    const update = () => {
      const selected = preference();
      const resolved = selected === "auto" ? (media?.matches ? "dark" : "light") : selected;
      document.documentElement.dataset.theme = resolved;
      // Keep the resolved theme after the first visit, so the site opens with
      // the same appearance until the user toggles it.
      if (selected === "auto") {
        localStorage.setItem("starlight-theme", resolved);
      }
      globalThis.dispatchEvent(new Event(themeEvent));
    };
    const followSystem = () => {
      if (preference() === "auto") {
        update();
      }
    };

    update();
    media?.addEventListener("change", followSystem);
    return () => media?.removeEventListener("change", followSystem);
  }, []);

  return null;
}
