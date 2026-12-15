import { cp, copyFile, mkdir, rm } from "node:fs/promises";

await mkdir("www", { recursive: true });
await mkdir("www/vendor", { recursive: true });
await copyFile("index.html", "www/index.html");
await cp("js", "www/js", { recursive: true });
await cp("css", "www/css", { recursive: true });
await rm("www/pikachu.gif", { force: true });
await copyFile("app-icon.png", "www/app-icon.png");
for (let index = 1; index <= 6; index += 1) {
  await copyFile(`drop${index}.png`, `www/drop${index}.png`);
}
await copyFile("musicfree-worker.js", "www/musicfree-worker.js");
await copyFile("musicfree-plugin-catalog.js", "www/musicfree-plugin-catalog.js");
await copyFile("node_modules/crypto-js/crypto-js.js", "www/vendor/crypto-js.js");
await copyFile("vendor/musicfree-modules.js", "www/vendor/musicfree-modules.js");
await copyFile("vendor/xz-decompress.js", "www/vendor/xz-decompress.js");
await copyFile("vendor/kugou_key.xz", "www/vendor/kugou_key.xz");
