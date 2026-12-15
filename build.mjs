import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { surfaceSources } from "./globes.js";

const root = new URL("./", import.meta.url);
const load = (path) => readFile(new URL(path, root), "utf8");
const [html, credits, styles, ...modules] = await Promise.all(
  [
    "index.html", "credit.html", "styles.css", "astronomy.js", "satellites.js", "globes.js", "ascii.js",
    "assets/aircraft/bird-of-prey-data.js", "assets/aircraft/dc-x-data.js", "aircraft-assets.js", "aircraft.js",
    "spaceplane.js", "voyager.js", "destruction.js", "scene.js", "flight-controls.js", "flight.js", "flight-settings.js", "app.js",
  ].map(load),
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
const faviconHref = "./assets/favicon.png?v=venturestar-ascii";
const fontPath = "./assets/fonts/PretendardStdVariable.woff2";
const [favicon, font, fontLicense] = await Promise.all([
  readFile(new URL(faviconHref, root)), readFile(new URL(fontPath, root)), load("assets/fonts/Pretendard-OFL.txt"),
]);
const offlinePage = page.replaceAll('href="/credit"', 'href="./credits.html"')
  .replace(`href="${faviconHref}"`, `href="data:image/png;base64,${favicon.toString("base64")}"`)
  .replace(`<style>\n`, () => `<style>\n/*\n${fontLicense}\n*/\n`)
  .replace(`url("${fontPath}")`, `url("data:font/woff2;base64,${font.toString("base64")}")`);

async function buildPage(folder, template, code) {
  const destination = new URL(folder, root);
  const output = template.replace('<script type="module" src="./app.js"></script>',
    () => `<script type="module">\n${code}</script>`);
  const creditsPage = folder === "offline/" ? credits.replace('href="./"', 'href="./index.html"') : credits;
  await mkdir(destination, { recursive: true });
  await Promise.all([
    writeFile(new URL("index.html", destination), output),
    writeFile(new URL(folder === "offline/" ? "credits.html" : "credit.html", destination), creditsPage),
  ]);
}

await buildPage("offline/", offlinePage, offlineScript);
const birdSource = "assets/aircraft/bird-of-prey-source.zip";
await mkdir(new URL("./offline/assets/aircraft/", root), { recursive: true });
await cp(new URL(birdSource, root), new URL(`offline/${birdSource}`, root));
if (!offlineOnly) {
  await buildPage("dist/", page, script);
  await Promise.all([
    cp(new URL("assets/", root), new URL("dist/assets/", root), { recursive: true }),
    writeFile(new URL("dist/_redirects", root), "/credits.html /credit 301\n/credits /credit 301\n"),
    writeFile(new URL("dist/credits.html", root),
      '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/credit"><title>ORBXT</title><a href="/credit">Credits</a>'),
    cp(new URL("robots.txt", root), new URL("dist/robots.txt", root)),
    cp(new URL("sitemap.xml", root), new URL("dist/sitemap.xml", root)),
  ]);
}
