import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { surfaceSources } from "./globes.js";

const root = new URL("./", import.meta.url);
const load = (path) => readFile(new URL(path, root), "utf8");
const [html, credits, styles, ...modules] = await Promise.all(
  ["index.html", "credits.html", "styles.css", "astronomy.js", "satellites.js", "globes.js", "ascii.js", "scene.js", "spaceplane.js", "flight-controls.js", "flight.js", "app.js"].map(load),
);
const offlineOnly = process.argv.includes("--offline");

// Modules share no top-level names and are ordered by dependency.
const script = modules.map((source) => source
  .replace(/^import [^\n]+\n/gm, "")
  .replace(/^export /gm, "")
).join("\n");

const surfaceFiles = Object.values(surfaceSources);
const surfaceMaps = await Promise.all(surfaceFiles.map((file) => readFile(new URL(file, root))));
let offlineScript = script;
for (const [index, file] of surfaceFiles.entries()) {
  const mime = file.endsWith(".webp") ? "webp" : "jpeg";
  const data = `data:image/${mime};base64,${surfaceMaps[index].toString("base64")}`;
  offlineScript = offlineScript.replace(JSON.stringify(file), JSON.stringify(data));
}

const page = html.replace('<link rel="stylesheet" href="./styles.css">', () => `<style>\n${styles}</style>`);
const faviconPath = "./assets/favicon.png";
const favicon = await readFile(new URL(faviconPath, root));
const offlinePage = page.replace(`href="${faviconPath}"`, `href="data:image/png;base64,${favicon.toString("base64")}"`);

async function buildPage(folder, template, code, beforeModule = "") {
  const destination = new URL(folder, root);
  const output = template.replace('<script type="module" src="./app.js"></script>',
    () => `${beforeModule}<script type="module">\n${code}</script>`);
  await mkdir(destination, { recursive: true });
  await Promise.all([
    writeFile(new URL("index.html", destination), output),
    writeFile(new URL("credits.html", destination), credits),
  ]);
}

await buildPage("offline/", offlinePage, offlineScript);
if (!offlineOnly) {
  // Local file origins can block WebGL texture uploads. The offline preview
  // embeds its maps, while the hosted page requests them only as needed.
  const preview = '<script>if (location.protocol === "file:") location.replace("../offline/index.html");</script>\n';
  await buildPage("dist/", page, script, preview);
  await cp(new URL("assets/", root), new URL("dist/assets/", root), { recursive: true });
}
