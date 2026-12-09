// Renders the app icons from icon-svg.mjs with headless Chrome.
// Run from a folder with puppeteer-core installed (as for the smoke test):
//   CHROME_PATH=<chrome> node <repo>/scripts/icons/render-icons.mjs
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { anyIcon, faviconIcon, maskableIcon } from "./icon-svg.mjs";

const puppeteer = createRequire(`${process.cwd()}/`)("puppeteer-core");
const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const web = join(repo, "artifacts/poker-dashboard/public");
const res = join(repo, "android/app/src/main/res");

writeFileSync(join(web, "favicon.svg"), faviconIcon());
writeFileSync(join(web, "icons/icon.svg"), anyIcon());

const targets = [
  [anyIcon, 512, join(web, "icons/icon-512.png")],
  [anyIcon, 192, join(web, "icons/icon-192.png")],
  [anyIcon, 180, join(web, "icons/apple-touch-icon.png")],
  [maskableIcon, 512, join(web, "icons/icon-maskable.png")],
  [maskableIcon, 192, join(web, "icons/icon-maskable-192.png")],
  [anyIcon, 512, join(repo, "android/store_icon.png")],
  [anyIcon, 512, join(repo, "android/store/icon-512.png")],
  ...[["mdpi", 48, 82, 300], ["hdpi", 72, 123, 450], ["xhdpi", 96, 164, 600], ["xxhdpi", 144, 246, 900], ["xxxhdpi", 192, 328, 1200]].flatMap(
    ([density, launcher, maskable, splash]) => [
      [anyIcon, launcher, join(res, `mipmap-${density}/ic_launcher.png`)],
      [maskableIcon, maskable, join(res, `mipmap-${density}/ic_maskable.png`)],
      [anyIcon, splash, join(res, `drawable-${density}/splash.png`)],
    ],
  ),
];

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true });
const page = await browser.newPage();
for (const [make, size, out] of targets) {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${make().replace('width="512" height="512"', `width="${size}" height="${size}"`)}</body></html>`,
  );
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  console.log(`${size}px  ${out.replace(repo + "/", "")}`);
}
await browser.close();
