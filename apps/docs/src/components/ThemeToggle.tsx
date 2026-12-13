import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Switch } from "./ui/switch";

type Theme = "dark" | "light";

const themeEvent = "efkit-theme-change";

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function selectTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("starlight-theme", theme);
  globalThis.dispatchEvent(new Event(themeEvent));
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const update = () => setTheme(currentTheme());
    update();
    globalThis.addEventListener(themeEvent, update);
    return () => globalThis.removeEventListener(themeEvent, update);
  }, []);

  const dark = theme === "dark";
  return (
    <span className="theme-toggle" data-ready={theme !== null}>
      <Switch
        className="switch-track"
        aria-label="Dark mode"
        checked={dark}
        onCheckedChange={(checked) => selectTheme(checked ? "dark" : "light")}
      />
      <Sun aria-hidden className="sun-icon size-3" />
      <Moon aria-hidden className="moon-icon size-3" />
    </span>
  );
}
