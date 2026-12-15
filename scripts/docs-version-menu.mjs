import semver from "semver";
import { docsAssembly } from "./docs-assembly.mjs";

const header = /<header\b[^>]*>[\s\S]*?<\/header>/;
const placeholder =
  /<span\b(?=[^>]*\sdata-efkit-version-selector(?:[=\s>]))[^>]*>\s*Development\s*<\/span>/;
const island =
  /<astro-island\b[^>]*>(?:(?!<\/astro-island>)[\s\S])*?\bdata-efkit-version-selector\b(?:(?!<\/astro-island>)[\s\S])*?<\/astro-island>/;
const chevron =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const check =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

// The same rules the site's own selector uses, so both dropdowns look alike.
const menuStyle = `<style>
.docs-version { font-size: var(--sl-text-sm); }
.legacy-version-menu { position: relative; }
.docs-version-trigger {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 8.5rem;
  max-width: 34vw;
  padding: 0.3rem 0.5rem;
  border: 1px solid var(--sl-color-gray-5);
  color: var(--sl-color-text);
  background: var(--sl-color-bg-nav);
  font: inherit;
  cursor: pointer;
  list-style: none;
}
.docs-version-trigger::-webkit-details-marker { display: none; }
.docs-version-major { font-weight: 500; }
.docs-version-channel,
.docs-version-availability {
  margin-inline-start: auto;
  color: var(--sl-color-gray-3);
  font-size: 0.8em;
}
.docs-version-channel {
  padding: 0 0.375rem;
  color: var(--sl-color-gray-2);
  background: var(--sl-color-gray-6);
  line-height: 1.5;
}
.docs-version-trigger svg,
.docs-version-option svg { width: 0.875rem; height: 0.875rem; flex: none; }
.legacy-version-menu[open] .docs-version-trigger svg { rotate: 180deg; }
.docs-version-content {
  position: absolute;
  inset-inline-end: 0;
  z-index: 1;
  inline-size: max-content;
  min-inline-size: 100%;
  margin-block-start: 0.25rem;
  padding: 0.25rem;
  border: 1px solid var(--sl-color-gray-5);
  color: var(--sl-color-text);
  background: var(--sl-color-bg-nav);
  box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 0.15);
}
.docs-version-option {
  display: grid;
  grid-template-columns: auto auto 1fr auto 1rem;
  align-items: center;
  gap: 0.5rem;
  padding: 0.4rem 0.5rem;
  color: inherit;
  line-height: 1.25rem;
  text-decoration: none;
}
.docs-version-option .docs-version-channel { margin-inline-start: 0; }
.docs-version-option:hover,
.docs-version-option:focus-visible { background: var(--sl-color-gray-6); }
</style>`;

// An open menu closes on Escape or a click elsewhere, as a dropdown does.
const menuScript = `<script>
if (new URL(location.href).searchParams.has("page-unavailable")) {
  const notice = document.querySelector("#page-unavailable") || document.createElement("p");
  notice.id = "page-unavailable";
  notice.setAttribute("role", "status");
  notice.textContent = "The page is not available in this version. You are viewing its index instead.";
  notice.removeAttribute("hidden");
  if (!notice.isConnected) document.querySelector("main")?.prepend(notice);
}
for (const menu of document.querySelectorAll(".legacy-version-menu")) {
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (menu.open && !menu.contains(event.target)) {
      menu.open = false;
    }
  });
}
</script>`;

// A snapshot reads `v<major>`; one built without a release keeps its slug. The newest major
// comes first.
function major(snapshot) {
  return semver.valid(snapshot.version) ? semver.major(snapshot.version) : Infinity;
}

// The latest stable release, and the newest alpha when it is a later version.
function listedSnapshots(snapshots) {
  const stable = snapshots.find(
    (snapshot) => docsAssembly.channel(snapshot, snapshots) === "latest",
  );
  const alpha = snapshots.find((snapshot) => snapshot.channel === "alpha");
  if (!stable) {
    return alpha ? [alpha] : [];
  }
  return alpha && semver.gt(alpha.version, stable.version) ? [alpha, stable] : [stable];
}

export function addLegacyVersionMenu(html, base, current, route, snapshots) {
  const label = (snapshot) =>
    Number.isFinite(major(snapshot)) ? `v${major(snapshot)}` : snapshot.slug;
  const updated = html.replace(header, (markup) => {
    const render = () => {
      const encoded = route.split("/").map(encodeURIComponent).join("/");
      const name = label(current);
      const channel = docsAssembly.channel(current, snapshots);
      const title = `${current.slug} ${current.version}`;
      const options = listedSnapshots(snapshots).map((snapshot) => {
        const available = route === "" || snapshot.pages.has(route);
        const href = `${base}/${snapshot.slug}/${available ? encoded : "?page-unavailable=1"}`;
        const active = snapshot === current;
        return `<a class="docs-version-option" href="${href}"${active ? ' aria-current="page"' : ""} title="${snapshot.slug} ${snapshot.version}"><span class="docs-version-major">${label(snapshot)}</span><span class="docs-version-channel">${docsAssembly.channel(snapshot, snapshots)}</span><span class="docs-version-availability">${available ? "Available" : "Unavailable"}</span>${active ? check : ""}</a>`;
      });
      return `<details class="legacy-version-menu" data-efkit-version-selector data-pagefind-ignore><summary class="docs-version-trigger" aria-label="Documentation version: ${title}" title="${title}"><span class="docs-version-major">${name}</span><span class="docs-version-channel">${channel}</span>${chevron}</summary><div class="docs-version-content">${options.join("")}</div></details>`;
    };
    const replaced = markup.replace(placeholder, render);
    if (replaced !== markup) {
      return replaced;
    }
    return markup.replace(island, render);
  });
  if (updated === html) {
    return html;
  }
  return updated
    .replace("</head>", `${menuStyle}</head>`)
    .replace("</body>", `${menuScript}</body>`);
}
