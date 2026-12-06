import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const media = Buffer.from("ID3-media-proxy-test");
const upstreamRequests = [];

const upstream = createServer((request, response) => {
  upstreamRequests.push({
    path: request.url,
    method: request.method,
    range: request.headers.range || "",
    referer: request.headers.referer || "",
    userAgent: request.headers["user-agent"] || ""
  });
  if (request.url === "/broken.mp3") {
    response.writeHead(200, {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(media.length * 4)
    });
    response.write(media.subarray(0, 4));
    setTimeout(() => response.destroy(new Error("simulated upstream stream failure")), 10);
    return;
  }
  response.setHeader("Content-Type", "audio/mpeg");
  response.setHeader("Accept-Ranges", "bytes");
  if (request.method === "HEAD") {
    response.setHeader("Content-Length", String(media.length));
    response.writeHead(200);
    response.end();
    return;
  }
  const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || "");
  if (match) {
    const start = Number(match[1]);
    const requestedEnd = match[2] ? Number(match[2]) : media.length - 1;
    const end = Math.min(requestedEnd, media.length - 1);
    const chunk = media.subarray(start, end + 1);
    response.setHeader("Content-Range", `bytes ${start}-${end}/${media.length}`);
    response.setHeader("Content-Length", String(chunk.length));
    response.writeHead(206);
    response.end(chunk);
    return;
  }
  response.setHeader("Content-Length", String(media.length));
  response.writeHead(200);
  response.end(media);
});

await new Promise(done => upstream.listen(0, "127.0.0.1", done));
const upstreamPort = upstream.address().port;

const reserved = createServer();
await new Promise(done => reserved.listen(0, "127.0.0.1", done));
const proxyPort = reserved.address().port;
await new Promise(done => reserved.close(done));

const proxy = spawn(
  process.execPath,
  [resolve(root, "scripts", "serve-web.mjs"), String(proxyPort)],
  {
    cwd: root,
    env: { ...process.env, HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  }
);

let proxyError = "";
proxy.stderr.on("data", chunk => {
  proxyError += chunk.toString();
});
await Promise.race([
  new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(
      () => rejectReady(new Error(`Media proxy did not start\n${proxyError}`)),
      10_000
    );
    proxy.stdout.on("data", chunk => {
      if (!chunk.toString().includes("MusicSquare web:")) return;
      clearTimeout(timer);
      resolveReady();
    });
    proxy.once("exit", code => {
      clearTimeout(timer);
      rejectReady(new Error(`Media proxy exited (${code})\n${proxyError}`));
    });
  }),
  once(proxy, "error").then(([error]) => {
    throw error;
  })
]);

try {
  const pluginHeaders = {
    Referer: "https://source.example/player",
    "User-Agent": "MusicSquare media test"
  };
  const mediaUrl = new URL(`http://127.0.0.1:${proxyPort}/api/musicfree-media`);
  mediaUrl.searchParams.set("url", `http://127.0.0.1:${upstreamPort}/track.mp3`);
  mediaUrl.searchParams.set(
    "headers",
    Buffer.from(JSON.stringify(pluginHeaders)).toString("base64url")
  );

  const preflight = await fetch(mediaUrl, {
    method: "OPTIONS",
    headers: {
      Origin: "http://127.0.0.1:4173",
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "Range"
    },
    signal: AbortSignal.timeout(10_000)
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
  assert.match(preflight.headers.get("access-control-allow-methods"), /GET/);
  assert.match(preflight.headers.get("access-control-allow-methods"), /HEAD/);
  assert.match(preflight.headers.get("access-control-allow-headers"), /Range/i);

  const head = await fetch(mediaUrl, {
    method: "HEAD",
    signal: AbortSignal.timeout(10_000)
  });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-type"), "audio/mpeg");
  assert.equal(head.headers.get("content-length"), String(media.length));
  assert.equal(head.headers.get("x-musicfree-media"), "1");

  const ranged = await fetch(mediaUrl, {
    headers: { Range: "bytes=0-3" },
    signal: AbortSignal.timeout(10_000)
  });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get("content-range"), `bytes 0-3/${media.length}`);
  assert.equal(ranged.headers.get("accept-ranges"), "bytes");
  assert.match(
    ranged.headers.get("access-control-expose-headers"),
    /Content-Range/i
  );
  assert.deepEqual(
    Buffer.from(await ranged.arrayBuffer()),
    media.subarray(0, 4)
  );

  const proxyResponse = await fetch(
    `http://127.0.0.1:${proxyPort}/api/musicfree-proxy`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: `http://127.0.0.1:${upstreamPort}/track.mp3`,
        method: "GET",
        headers: {
          ...pluginHeaders,
          Range: "bytes=0-3"
        },
        body: null
      }),
      signal: AbortSignal.timeout(10_000)
    }
  );
  assert.equal(proxyResponse.status, 206);
  assert.equal(
    proxyResponse.headers.get("content-range"),
    `bytes 0-3/${media.length}`
  );
  assert.equal(proxyResponse.headers.get("x-musicfree-proxy"), "1");
  assert.match(
    proxyResponse.headers.get("access-control-expose-headers"),
    /Content-Range/i
  );
  assert.deepEqual(
    Buffer.from(await proxyResponse.arrayBuffer()),
    media.subarray(0, 4)
  );

  const brokenUrl = new URL(`http://127.0.0.1:${proxyPort}/api/musicfree-media`);
  brokenUrl.searchParams.set("url", `http://127.0.0.1:${upstreamPort}/broken.mp3`);
  brokenUrl.searchParams.set(
    "headers",
    Buffer.from(JSON.stringify(pluginHeaders)).toString("base64url")
  );
  await assert.rejects(async () => {
    const broken = await fetch(brokenUrl, {
      signal: AbortSignal.timeout(10_000)
    });
    await broken.arrayBuffer();
  });
  const afterBroken = await fetch(mediaUrl, {
    method: "HEAD",
    signal: AbortSignal.timeout(10_000)
  });
  assert.equal(afterBroken.status, 200, "A broken media stream must not stop the proxy");

  assert.equal(upstreamRequests[0].method, "HEAD");
  assert.equal(upstreamRequests[1].range, "bytes=0-3");
  assert.equal(upstreamRequests[2].range, "bytes=0-3");
  assert.equal(upstreamRequests[3].path, "/broken.mp3");
  assert.equal(upstreamRequests[4].method, "HEAD");
  for (const request of upstreamRequests) {
    assert.equal(request.referer, pluginHeaders.Referer);
    assert.equal(request.userAgent, pluginHeaders["User-Agent"]);
  }

  console.log("Verified MusicFree media proxy CORS, HEAD, Range, and plugin headers.");
} finally {
  proxy.kill();
  await Promise.race([
    once(proxy, "exit"),
    new Promise(done => setTimeout(done, 2_000))
  ]);
  await new Promise(done => upstream.close(done));
}
