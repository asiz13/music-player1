import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";

const HEB_REPOSITORY = "https://github.com/hebijunge/musicfree-plugins.git";
const OFFICIAL_REPOSITORY = "https://github.com/maotoumao/MusicFreePlugins.git";
const PINNED_HEB_COMMIT = "983443892a06a0b2140845306d2ffcdd4bdeba94";
const PINNED_OFFICIAL_COMMIT = "da59d0316f20d7b3e42aba760ecb89012fcf2a6b";
const LATEST = process.argv.includes("--latest");

const categories = [
  { key: "common", label: "常用平台", description: "QQ、酷我、酷狗、咪咕、网易云、汽水、B站" },
  { key: "official", label: "MusicFree 官方示例", description: "来自 maotoumao/MusicFreePlugins 的官方示例插件" },
  { key: "radio", label: "有声书 / 电台", description: "有声书、FM 与播客" },
  { key: "music", label: "其他音乐", description: "千千、Apple Music、JOOX、Jamendo 等" },
  { key: "djhq", label: "DJ / 电音", description: "DJ、舞曲与电音" },
  { key: "dj64", label: "DJ 低音质", description: "仅提供较低码率在线流的 DJ 音源" },
  { key: "all", label: "全部音源", description: "完整 MusicFree 音源目录" }
];

function remoteHead(repository, ref) {
  const output = execFileSync("git", ["ls-remote", repository, ref], {
    encoding: "utf8"
  }).trim();
  const commit = output.split(/\s+/)[0];
  if (!/^[a-f0-9]{40}$/.test(commit)) {
    throw new Error(`Unable to resolve ${repository} ${ref}`);
  }
  return commit;
}

async function fetchText(url, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "MusicSquare-plugin-bundler/1.0" }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise(resolve => setTimeout(resolve, attempt * 400));
      }
    }
  }
  throw new Error(`${url}: ${lastError?.message || "download failed"}`);
}

function sha256Base64(value) {
  return createHash("sha256").update(value).digest("base64");
}

function normalizeVersion(version) {
  const value = String(version || "").trim().replace(/^v/i, "");
  return value || "1.0.0";
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const hebCommit = LATEST ? remoteHead(HEB_REPOSITORY, "HEAD") : PINNED_HEB_COMMIT;
const officialCommit = LATEST
  ? remoteHead(OFFICIAL_REPOSITORY, "refs/heads/v0.1")
  : PINNED_OFFICIAL_COMMIT;

const hebManifestUrl =
  `https://raw.githubusercontent.com/hebijunge/musicfree-plugins/${hebCommit}/mf-cats.json`;
const officialManifestUrl =
  `https://raw.githubusercontent.com/maotoumao/MusicFreePlugins/${officialCommit}/plugins.json`;

const [hebManifestText, officialManifestText] = await Promise.all([
  fetchText(hebManifestUrl),
  fetchText(officialManifestUrl)
]);
const hebManifest = JSON.parse(hebManifestText);
const officialManifest = JSON.parse(officialManifestText);

if (!Array.isArray(hebManifest.plugins) || !Array.isArray(officialManifest.plugins)) {
  throw new Error("The MusicFree plugin manifests have an unexpected shape");
}

const hebEntries = await mapLimit(hebManifest.plugins, 8, async item => {
  const fileName = String(item.file || "");
  if (!/\.js$/i.test(fileName)) throw new Error(`Invalid MusicFree file name: ${fileName}`);
  const rawUrl =
    `https://raw.githubusercontent.com/hebijunge/musicfree-plugins/${hebCommit}/plugins/${fileName}`;
  const cdnUrl =
    `https://cdn.jsdelivr.net/gh/hebijunge/musicfree-plugins@${hebCommit}/plugins/${fileName}`;
  let code;
  try {
    code = await fetchText(rawUrl);
  } catch {
    code = await fetchText(cdnUrl);
  }
  const bytes = Buffer.byteLength(code, "utf8");
  if (!bytes || bytes > 5_000_000) throw new Error(`${fileName}: invalid source size ${bytes}`);
  return {
    id: fileName.replace(/\.js$/i, ""),
    name: String(item.name || fileName),
    version: normalizeVersion(item.version),
    fileName,
    sha256: sha256Base64(code),
    category: categories.some(category => category.key === item.category)
      ? item.category
      : "music",
    source: "hebijunge/musicfree-plugins",
    sourceLabel: "GitHub 插件库",
    topQuality: String(item.topQuality || ""),
    registryUrl: rawUrl,
    downloadUrl: rawUrl,
    code
  };
});

const officialEntries = await mapLimit(officialManifest.plugins, 6, async item => {
  const sourceUrl = new URL(String(item.url || ""));
  const match = sourceUrl.pathname.match(/\/dist\/([^/]+)\/index\.js$/i);
  if (!match) throw new Error(`Invalid official MusicFree plugin URL: ${item.url}`);
  const key = match[1];
  const fileName = `official-${key}.plugin.js`;
  const rawUrl =
    `https://raw.githubusercontent.com/maotoumao/MusicFreePlugins/${officialCommit}/dist/${key}/index.js`;
  const code = await fetchText(rawUrl);
  const bytes = Buffer.byteLength(code, "utf8");
  if (!bytes || bytes > 5_000_000) throw new Error(`${fileName}: invalid source size ${bytes}`);
  return {
    id: fileName.replace(/\.js$/i, ""),
    name: String(item.name || key),
    version: normalizeVersion(item.version),
    fileName,
    sha256: sha256Base64(code),
    category: "official",
    source: "maotoumao/MusicFreePlugins",
    sourceLabel: "MusicFree 官方示例",
    topQuality: "",
    registryUrl: rawUrl,
    downloadUrl: rawUrl,
    code
  };
});

const catalog = [...hebEntries, ...officialEntries].map(({ code, ...entry }) => entry);
const sources = Object.fromEntries(
  [...hebEntries, ...officialEntries].map(entry => [entry.fileName, entry.code])
);

if (new Set(catalog.map(entry => entry.id)).size !== catalog.length) {
  throw new Error("MusicFree catalog contains duplicate plugin ids");
}
if (new Set(catalog.map(entry => entry.fileName)).size !== catalog.length) {
  throw new Error("MusicFree catalog contains duplicate file names");
}

const metadata = {
  generatedAt: new Date().toISOString(),
  githubCommit: hebCommit,
  officialCommit,
  count: catalog.length,
  categories: categories.map(category => ({
    ...category,
    count:
      category.key === "all"
        ? catalog.length
        : catalog.filter(entry => entry.category === category.key).length
  })),
  catalog
};

const safeJson = value =>
  JSON.stringify(value).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const output = [
  `// Generated from hebijunge/musicfree-plugins@${hebCommit} and`,
  `// maotoumao/MusicFreePlugins@${officialCommit}; every plugin hash is SHA-256 verified.`,
  `window.MUSICFREE_PLUGIN_META=Object.freeze(${safeJson(metadata)});`,
  `window.MUSICFREE_PLUGIN_SOURCES=Object.freeze(${safeJson(sources)});`,
  ""
].join("\n");

await writeFile("musicfree-plugin-catalog.js", output, "utf8");
console.log(
  `Bundled ${catalog.length} MusicFree plugins ` +
  `(${hebEntries.length} GitHub library, ${officialEntries.length} official examples).`
);
