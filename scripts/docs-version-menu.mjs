const header = /<header\b[^>]*>[\s\S]*?<\/header>/;
const placeholder =
  /<span\b(?=[^>]*\sdata-efkit-version-selector(?:[=\s>]))[^>]*>\s*Development\s*<\/span>/;

const menuStyle = `<style>
.legacy-version-menu { position: relative; font-size: var(--sl-text-sm); }
.legacy-version-menu summary { cursor: pointer; white-space: nowrap; }
.legacy-version-menu ul {
  position: absolute;
  inset-inline-end: 0;
  z-index: 1;
  inline-size: max-content;
  max-inline-size: 15rem;
  margin: 0;
  padding: .25rem;
  list-style: none;
  border: 1px solid var(--sl-color-gray-5);
  background: var(--sl-color-bg-nav);
}
.legacy-version-menu a { display: block; padding: .25rem .5rem; color: var(--sl-color-text); }
.legacy-version-menu a[aria-current="page"] { font-weight: bold; }
</style>`;

export function addLegacyVersionMenu(html, base, current, route, snapshots) {
  const updated = html.replace(header, (markup) =>
    markup.replace(placeholder, () => {
      const encoded = route.split("/").map(encodeURIComponent).join("/");
      const options = snapshots.map((snapshot) => {
        const available = route === "" || snapshot.pages.has(route);
        const href = `${base}/${snapshot.slug}/${available ? encoded : "?page-unavailable=1"}`;
        const active = snapshot === current ? ' aria-current="page"' : "";
        const label = `${snapshot.slug} ${snapshot.version}${available ? "" : " (index)"}`;
        return `<li><a href="${href}"${active}>${label}</a></li>`;
      });
      return `<details class="legacy-version-menu" data-efkit-version-selector data-pagefind-ignore><summary aria-label="Documentation version: ${current.slug} ${current.version}">${current.slug} <small>${current.version}</small></summary><ul aria-label="Documentation versions">${options.join("")}</ul></details>`;
    }),
  );
  return updated === html ? html : updated.replace("</head>", `${menuStyle}</head>`);
}
