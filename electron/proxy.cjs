const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const PROXY_PATHS = new Set(['/api/musicfree-proxy', '/api/musicfree-media']);

function setCorsHeaders(response, expose = '') {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
  response.setHeader(
    'Access-Control-Allow-Headers',
    'Accept, Content-Type, Range, Origin, X-Requested-With'
  );
  const exposed = new Set([
    'Content-Length',
    'Content-Range',
    'Accept-Ranges',
    'Content-Type',
    'X-MusicFree-Proxy',
    'X-MusicFree-Proxy-Error',
    'X-MusicFree-Media',
    ...String(expose).split(',').map(value => value.trim()).filter(Boolean)
  ]);
  response.setHeader('Access-Control-Expose-Headers', [...exposed].join(', '));
  response.setHeader('Vary', 'Origin');
}

function handleCorsPreflight(request, response) {
  if (request.method !== 'OPTIONS') return false;
  setCorsHeaders(response, 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
  response.writeHead(204);
  response.end();
  return true;
}

async function readRequestBody(request, limit = 2_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('Request body is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sanitizeHeaders(source) {
  const headers = {};
  for (const [name, value] of Object.entries(source || {})) {
    const lower = name.toLowerCase();
    if (['host', 'content-length', 'connection', 'transfer-encoding'].includes(lower)) {
      continue;
    }
    headers[name] = String(value);
  }
  return headers;
}

async function proxyMusicFreeRequest(request, response) {
  try {
    setCorsHeaders(response, 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
    const payload = JSON.parse(await readRequestBody(request));
    const target = new URL(String(payload.url || ''));
    if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Invalid proxy target');

    const method = String(payload.method || 'GET').toUpperCase();
    if (!/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(method)) {
      throw new Error('Invalid proxy method');
    }

    const upstream = await fetch(target, {
      method,
      headers: sanitizeHeaders(payload.headers),
      body: method === 'GET' || method === 'HEAD' || payload.body == null
        ? undefined
        : String(payload.body),
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000)
    });
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (bytes.length > 5_000_000) throw new Error('Upstream response is too large');

    response.statusCode = upstream.status;
    response.statusMessage = upstream.statusText;
    response.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
    for (const name of ['accept-ranges', 'content-range', 'etag', 'last-modified']) {
      const value = upstream.headers.get(name);
      if (value) response.setHeader(name, value);
    }
    if (request.method === 'HEAD') {
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) response.setHeader('Content-Length', contentLength);
    } else {
      response.setHeader('Content-Length', bytes.length);
    }
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-MusicFree-Proxy', '1');
    response.end(bytes);
  } catch (error) {
    setCorsHeaders(response);
    response.writeHead(502, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-MusicFree-Proxy': '1',
      'X-MusicFree-Proxy-Error': '1'
    });
    response.end(JSON.stringify({ error: error?.message || 'MusicFree proxy failed' }));
  }
}

async function proxyMusicFreeMedia(request, response) {
  try {
    setCorsHeaders(response, 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
    const requestUrl = new URL(request.url, 'http://127.0.0.1');
    const target = new URL(String(requestUrl.searchParams.get('url') || ''));
    if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Invalid media target');

    const encodedHeaders = requestUrl.searchParams.get('headers') || '';
    let pluginHeaders = {};
    if (encodedHeaders && encodedHeaders.length <= 16_000) {
      const parsed = JSON.parse(Buffer.from(encodedHeaders, 'base64url').toString('utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) pluginHeaders = parsed;
    }
    const headers = sanitizeHeaders(pluginHeaders);
    if (!Object.keys(headers).some(name => name.toLowerCase() === 'accept-encoding')) {
      headers['Accept-Encoding'] = 'identity';
    }
    if (request.headers.range && !Object.keys(headers).some(name => name.toLowerCase() === 'range')) {
      headers.Range = request.headers.range;
    }

    const upstream = await fetch(target, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(90_000)
    });
    response.statusCode = upstream.status;
    response.statusMessage = upstream.statusText;
    for (const name of [
      'accept-ranges',
      'content-length',
      'content-range',
      'content-type',
      'etag',
      'last-modified'
    ]) {
      const value = upstream.headers.get(name);
      if (value) response.setHeader(name, value);
    }
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-MusicFree-Media', '1');
    if (request.method === 'HEAD') {
      response.end();
    } else if (upstream.body) {
      await pipeline(Readable.fromWeb(upstream.body), response);
    } else {
      response.end();
    }
  } catch (error) {
    if (!response.headersSent) {
      setCorsHeaders(response, 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
      response.writeHead(502, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-MusicFree-Media': '1'
      });
    } else if (!response.writableEnded) {
      response.destroy(error);
      return;
    }
    if (!response.writableEnded) {
      response.end(JSON.stringify({ error: error?.message || 'MusicFree media proxy failed' }));
    }
  }
}

async function handleMusicFreeProxy(request, response) {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  if (!PROXY_PATHS.has(pathname)) return false;
  if (handleCorsPreflight(request, response)) return true;
  if (pathname === '/api/musicfree-proxy') {
    await proxyMusicFreeRequest(request, response);
  } else {
    await proxyMusicFreeMedia(request, response);
  }
  return true;
}

module.exports = { handleMusicFreeProxy };
