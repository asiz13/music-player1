import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const root = resolve(import.meta.dirname, "..", "www");
const port = Number(process.argv[2] || process.env.PORT || 4173);
const host = process.env.HOST || "127.0.0.1";
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

function setCorsHeaders(response, expose = "") {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "Accept, Content-Type, Range, Origin, X-Requested-With"
  );
  const exposed = new Set(
    [
      "Content-Length",
      "Content-Range",
      "Accept-Ranges",
      "Content-Type",
      "X-MusicFree-Proxy",
      "X-MusicFree-Proxy-Error",
      "X-MusicFree-Media",
      ...String(expose).split(",")
    ].map(value => value.trim()).filter(Boolean)
  );
  response.setHeader("Access-Control-Expose-Headers", [...exposed].join(", "));
  response.setHeader("Vary", "Origin");
}

function handleCorsPreflight(request, response) {
  if (request.method !== "OPTIONS") return false;
  setCorsHeaders(response, "Content-Length, Content-Range, Accept-Ranges, Content-Type");
  response.writeHead(204);
  response.end();
  return true;
}

async function readRequestBody(request, limit = 2_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error("Request body is too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function proxyMusicFreeRequest(request, response) {
  try {
    setCorsHeaders(
      response,
      "Content-Length, Content-Range, Accept-Ranges, Content-Type"
    );
    const payload = JSON.parse(await readRequestBody(request));
    const target = new URL(String(payload.url || ""));
    if (!["http:", "https:"].includes(target.protocol)) {
      throw new Error("Invalid proxy target");
    }
    const method = String(payload.method || "GET").toUpperCase();
    if (!method.match(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/)) {
      throw new Error("Invalid proxy method");
    }
    const headers = {};
    for (const [name, value] of Object.entries(payload.headers || {})) {
      const lower = name.toLowerCase();
      if (["host", "content-length", "connection", "transfer-encoding"].includes(lower)) {
        continue;
      }
      headers[name] = String(value);
    }
    const upstream = await fetch(target, {
      method,
      headers,
      body: method === "GET" || method === "HEAD" || payload.body == null
        ? undefined
        : String(payload.body),
      redirect: "follow",
      signal: AbortSignal.timeout(30_000)
    });
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (bytes.length > 5_000_000) throw new Error("Upstream response is too large");
    response.statusCode = upstream.status;
    response.statusMessage = upstream.statusText;
    response.setHeader(
      "Content-Type",
      upstream.headers.get("content-type") || "application/octet-stream"
    );
    for (const name of [
      "accept-ranges",
      "content-range",
      "etag",
      "last-modified"
    ]) {
      const value = upstream.headers.get(name);
      if (value) response.setHeader(name, value);
    }
    if (request.method === "HEAD") {
      const contentLength = upstream.headers.get("content-length");
      if (contentLength) response.setHeader("Content-Length", contentLength);
    } else {
      response.setHeader("Content-Length", bytes.length);
    }
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-MusicFree-Proxy", "1");
    response.end(bytes);
  } catch (error) {
    setCorsHeaders(response);
    response.writeHead(502, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
        "X-MusicFree-Proxy": "1",
        "X-MusicFree-Proxy-Error": "1"
    });
    response.end(JSON.stringify({
      error: error?.message || "MusicFree proxy failed"
    }));
  }
}

async function proxyMusicFreeMedia(request, response) {
  try {
    setCorsHeaders(
      response,
      "Content-Length, Content-Range, Accept-Ranges, Content-Type"
    );
    const requestUrl = new URL(request.url, `http://${host}`);
    const target = new URL(String(requestUrl.searchParams.get("url") || ""));
    if (!["http:", "https:"].includes(target.protocol)) {
      throw new Error("Invalid media target");
    }
    const encodedHeaders = requestUrl.searchParams.get("headers") || "";
    let pluginHeaders = {};
    if (encodedHeaders && encodedHeaders.length <= 16_000) {
      const parsed = JSON.parse(Buffer.from(encodedHeaders, "base64url").toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) pluginHeaders = parsed;
    }
    const headers = {};
    for (const [name, value] of Object.entries(pluginHeaders)) {
      const lower = name.toLowerCase();
      if (["host", "content-length", "connection", "transfer-encoding"].includes(lower)) {
        continue;
      }
      headers[name] = String(value);
    }
    if (!Object.keys(headers).some(name => name.toLowerCase() === "accept-encoding")) {
      headers["Accept-Encoding"] = "identity";
    }
    if (request.headers.range && !Object.keys(headers).some(name => name.toLowerCase() === "range")) {
      headers.Range = request.headers.range;
    }
    const upstream = await fetch(target, {
      method: request.method === "HEAD" ? "HEAD" : "GET",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(90_000)
    });
    response.statusCode = upstream.status;
    response.statusMessage = upstream.statusText;
    for (const name of [
      "accept-ranges",
      "content-length",
      "content-range",
      "content-type",
      "etag",
      "last-modified"
    ]) {
      const value = upstream.headers.get(name);
      if (value) response.setHeader(name, value);
    }
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-MusicFree-Media", "1");
    if (request.method === "HEAD") response.end();
    else if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), response);
    else response.end();
  } catch (error) {
    if (!response.headersSent) {
      setCorsHeaders(
        response,
        "Content-Length, Content-Range, Accept-Ranges, Content-Type"
      );
      response.writeHead(502, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-MusicFree-Media": "1"
      });
    } else if (!response.writableEnded) {
      response.destroy(error);
      return;
    }
    if (!response.writableEnded) {
      response.end(JSON.stringify({
        error: error?.message || "MusicFree media proxy failed"
      }));
    }
  }
}

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, `http://${host}`).pathname;
  if (pathname === "/api/musicfree-proxy" || pathname === "/api/musicfree-media") {
    if (handleCorsPreflight(request, response)) return;
  }
  if (pathname === "/api/musicfree-proxy") {
    await proxyMusicFreeRequest(request, response);
    return;
  }
  if (pathname === "/api/musicfree-media") {
    await proxyMusicFreeMedia(request, response);
    return;
  }
  try {
    const pathname = decodeURIComponent(new URL(request.url, `http://${host}`).pathname);
    const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const file = resolve(root, relative);
    if (!file.startsWith(root + "\\") && !file.startsWith(root + "/")) {
      throw new Error("Invalid path");
    }
    const body = await readFile(file);
    response.setHeader("Content-Type", contentTypes[extname(file)] || "application/octet-stream");
    response.setHeader("Cache-Control", "no-cache");
    response.end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
});

server.listen(port, host, () => {
  console.log(`MusicSquare web: http://${host}:${port}/`);
});
