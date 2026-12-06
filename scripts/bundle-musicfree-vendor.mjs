import { copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const outputDirectory = resolve(root, "vendor");
const outputFile = resolve(outputDirectory, "musicfree-modules.js");
const cryptoSource = resolve(root, "node_modules/crypto-js/crypto-js.js");
const cryptoOutput = resolve(outputDirectory, "crypto-js.js");

await mkdir(outputDirectory, { recursive: true });
await copyFile(cryptoSource, cryptoOutput);

await build({
  stdin: {
    contents: `
      import * as cheerio from "cheerio";
      import dayjs from "dayjs";
      import he from "he";
      import qs from "qs";
      import bigInt from "big-integer";
      import * as webdav from "webdav";

      const cheerioModule = Object.assign({}, cheerio, { default: cheerio });
      const qsModule = Object.assign({}, qs, { default: qs });
      const webdavModule = Object.assign({}, webdav, { default: webdav });
      const dayjsModule = Object.assign(dayjs, { default: dayjs });
      const heModule = Object.assign(he, { default: he });
      const bigIntModule = Object.assign(bigInt, { default: bigInt });

      export {
        cheerioModule as cheerio,
        dayjsModule as dayjs,
        heModule as he,
        qsModule as qs,
        bigIntModule as bigInt,
        webdavModule as webdav
      };
    `,
    resolveDir: root,
    sourcefile: "musicfree-modules-entry.js",
    loader: "js"
  },
  bundle: true,
  minify: true,
  platform: "browser",
  format: "iife",
  globalName: "MusicFreeVendor",
  footer: {
    js: "self.MusicFreeVendor=MusicFreeVendor;"
  },
  target: ["es2020"],
  define: {
    "process.env.NODE_ENV": '"production"',
    "window": "self"
  },
  outfile: outputFile,
  logLevel: "info"
});

console.log(`Bundled MusicFree shared modules at ${outputFile}`);
console.log(`Copied CryptoJS runtime to ${cryptoOutput}`);
