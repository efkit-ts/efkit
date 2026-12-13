import { closingParen } from "./closing-paren.js";
import { splitTopLevel } from "./split-top-level.js";

interface Rgba {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;
}

const functions = ["oklch(", "color-mix("];

/**
 * Rewrites `oklch()` colors and their mixes with `transparent` into hex and `rgba()`,
 * which mail clients read.
 */
export function toSrgbColor(value: string): string {
  let from = 0;
  for (let round = 0; round < 64; round++) {
    const at = Math.min(
      ...functions.map((name) => value.indexOf(name, from)).filter((index) => index !== -1),
    );
    if (!Number.isFinite(at)) {
      return value;
    }
    const close = closingParen(value, value.indexOf("(", at));
    const color = close === -1 ? undefined : rgbaOf(value.slice(at, close + 1));
    if (!color) {
      from = close === -1 ? value.length : close + 1;
      continue;
    }
    const text = format(color);
    value = value.slice(0, at) + text + value.slice(close + 1);
    from = at + text.length;
  }
  return value;
}

function format({ red, green, blue, alpha }: Rgba): string {
  if (alpha >= 1) {
    return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
  }
  return `rgba(${red}, ${green}, ${blue}, ${Math.round(alpha * 1000) / 1000})`;
}

function rgbaOf(text: string): Rgba | undefined {
  if (text.startsWith("oklch(")) {
    return oklchRgba(text.slice(6, -1));
  }
  return text.startsWith("color-mix(") ? mixedRgba(text.slice(10, -1)) : hexRgba(text);
}

function channel(linear: number): number {
  const clipped = Math.min(1, Math.max(0, linear));
  return Math.round(
    255 * (clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055),
  );
}

function oklchRgba(inner: string): Rgba | undefined {
  const [lightness = "", chroma = "", hue = ""] = inner.split(/\s+/);
  if (!lightness.endsWith("%")) {
    return undefined;
  }
  const l = Number(lightness.slice(0, -1)) / 100;
  const c = Number(chroma);
  const h = Number(hue.replace(/deg$/, ""));
  if (![l, c, h].every(Number.isFinite)) {
    return undefined;
  }
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    red: channel(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    green: channel(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    blue: channel(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
    alpha: 1,
  };
}

function hexRgba(text: string): Rgba | undefined {
  const short = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(text)?.[1];
  if (!short) {
    return undefined;
  }
  const full =
    short.length <= 4
      ? short
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : short;
  const [red, green, blue, alpha = "ff"] = full.match(/[\da-f]{2}/gi) ?? [];
  if (!red || !green || !blue) {
    return undefined;
  }
  return {
    red: Number.parseInt(red, 16),
    green: Number.parseInt(green, 16),
    blue: Number.parseInt(blue, 16),
    alpha: Number.parseInt(alpha, 16) / 255,
  };
}

function mixedRgba(inner: string): Rgba | undefined {
  const [space, ...components] = splitTopLevel(inner, ",").map((part) => part.trim());
  const colored = components.find((part) => part !== "transparent");
  if (!space?.startsWith("in ") || components.length !== 2 || !colored) {
    return undefined;
  }
  if (components.filter((part) => part === "transparent").length !== 1) {
    return undefined;
  }
  const cut = colored.lastIndexOf(" ");
  const base = rgbaOf(cut === -1 ? colored : colored.slice(0, cut));
  const percent = cut === -1 ? "100%" : colored.slice(cut + 1);
  const alpha = percent.endsWith("%") ? Number(percent.slice(0, -1)) / 100 : Number.NaN;
  if (!base || !Number.isFinite(alpha)) {
    return undefined;
  }
  return { ...base, alpha: base.alpha * alpha };
}
