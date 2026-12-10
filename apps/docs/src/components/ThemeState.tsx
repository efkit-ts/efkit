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
      document.documentElement.dataset.theme =
        selected === "auto" ? (media?.matches ? "dark" : "light") : selected;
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
