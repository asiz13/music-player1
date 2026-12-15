import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, extname } from 'node:path';
import { createCipheriv } from 'node:crypto';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, '.qa-local-unlock');
await mkdir(output, { recursive: true });

// ---------------------------------------------------------------------------
// Synthetic fixtures (independent JS builders; see music-geshizhuanhuan
// tests/builders.py for the reference format specs).
// ---------------------------------------------------------------------------

const FIXTURE_MP3 = makePlain(4096, 7);

function makePlain(length, seed = 1) {
  const out = Buffer.alloc(length);
  out[0] = 0xff;
  out[1] = 0xfb;
  out[2] = 0x90;
  out[3] = 0xc4;
  for (let index = 4; index < length; index += 1) {
    out[index] = (index * 37 + seed * 17 + (index >> 4) * 13) & 0xff;
  }
  return out;
}

const b64 = bytes => Buffer.from(bytes).toString('base64');
const u32le = value => {
  const out = Buffer.alloc(4);
  out.writeUInt32LE(value >>> 0, 0);
  return out;
};
const u32be = value => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value >>> 0, 0);
  return out;
};

// NCM -----------------------------------------------------------------------

const NCM_CORE_KEY = Buffer.from('hzHRAmso5kInbaxW', 'utf8');
const NCM_META_KEY = Buffer.from("#14ljk_!\\]&0U<'(", 'utf8');

function aes128EcbEncrypt(data, key) {
  const cipher = createCipheriv('aes-128-ecb', key, null);
  return Buffer.concat([cipher.update(data), cipher.final()]);
}

function ncmBox(rc4Key) {
  const sbox = Uint8Array.from({ length: 256 }, (_, index) => index);
  let j = 0;
  for (let index = 0; index < 256; index += 1) {
    j = (j + sbox[index] + rc4Key[index % rc4Key.length]) & 0xff;
    const swapped = sbox[index];
    sbox[index] = sbox[j];
    sbox[j] = swapped;
  }
  const box = new Uint8Array(256);
  for (let index = 0; index < 256; index += 1) {
    box[index] = sbox[(sbox[index] + sbox[(index + sbox[index]) & 0xff]) & 0xff];
  }
  return box;
}

function buildNcm(plain, rc4Key, meta, cover = null) {
  const keyPlain = Buffer.concat([Buffer.from('neteasecloudmusic', 'utf8'), rc4Key]);
  const keyBlob = Buffer.from(aes128EcbEncrypt(keyPlain, NCM_CORE_KEY).map(value => value ^ 0x64));
  const metaJson = Buffer.from(JSON.stringify(meta), 'utf8');
  const metaEnc = aes128EcbEncrypt(Buffer.concat([Buffer.from('music:', 'utf8'), metaJson]), NCM_META_KEY);
  const metaBlobRaw = Buffer.concat([
    Buffer.from("163 key(Don't modify):", 'latin1'),
    Buffer.from(metaEnc.toString('base64'), 'latin1')
  ]);
  const metaBlob = Buffer.from(metaBlobRaw.map(value => value ^ 0x63));
  let image = Buffer.alloc(8);
  if (cover) {
    image = Buffer.concat([u32le(cover.length), u32le(cover.length), cover]);
  }
  const box = ncmBox(rc4Key);
  const audio = Buffer.alloc(plain.length);
  for (let index = 0; index < plain.length; index += 1) {
    audio[index] = plain[index] ^ box[(index + 1) & 0xff];
  }
  return Buffer.concat([
    Buffer.from('CTENFDAM', 'latin1'),
    Buffer.from([0, 0]),
    u32le(keyBlob.length), keyBlob,
    u32le(metaBlob.length), metaBlob,
    Buffer.alloc(5),
    image,
    audio
  ]);
}

// QMC v1 / v2 ---------------------------------------------------------------

const REF_QMC_V1_KEY = Buffer.from([
  0xC3,0x4A,0xD6,0xCA,0x90,0x67,0xF7,0x52,0xD8,0xA1,0x66,0x62,0x9F,0x5B,0x09,0x00,
  0xC3,0x5E,0x95,0x23,0x9F,0x13,0x11,0x7E,0xD8,0x92,0x3F,0xBC,0x90,0xBB,0x74,0x0E,
  0xC3,0x47,0x74,0x3D,0x90,0xAA,0x3F,0x51,0xD8,0xF4,0x11,0x84,0x9F,0xDE,0x95,0x1D,
  0xC3,0xC6,0x09,0xD5,0x9F,0xFA,0x66,0xF9,0xD8,0xF0,0xF7,0xA0,0x90,0xA1,0xD6,0xF3,
  0xC3,0xF3,0xD6,0xA1,0x90,0xA0,0xF7,0xF0,0xD8,0xF9,0x66,0xFA,0x9F,0xD5,0x09,0xC6,
  0xC3,0x1D,0x95,0xDE,0x9F,0x84,0x11,0xF4,0xD8,0x51,0x3F,0xAA,0x90,0x3D,0x74,0x47,
  0xC3,0x0E,0x74,0xBB,0x90,0xBC,0x3F,0x92,0xD8,0x7E,0x11,0x13,0x9F,0x23,0x95,0x5E,
  0xC3,0x00,0x09,0x5B,0x9F,0x62,0x66,0xA1,0xD8,0x52,0xF7,0x67,0x90,0xCA,0xD6,0x4A
]);

function qmc1Transform(input, key, offsetStart = 0) {
  const out = Buffer.from(input);
  const boundary = 0x7fff;
  let position = offsetStart;
  let index = 0;
  while (index < out.length) {
    const phase = position <= boundary ? position % 128 : (position % boundary) % 128;
    const remaining = position <= boundary ? boundary + 1 - position : boundary - (position % boundary);
    const take = Math.min(remaining, out.length - index);
    for (let column = 0; column < take; column += 1) {
      out[index + column] ^= key[(phase + column) % key.length];
    }
    index += take;
    position += take;
  }
  return out;
}

function compressQmcMapKey(longKey) {
  const out = Buffer.alloc(128);
  for (let index = 0; index < 128; index += 1) {
    const source = (index * index + 71214) % longKey.length;
    const shift = (source + 4) % 8;
    // Reference key_compress uses the same `shift` for both directions; the
    // fixture must match real QMC v2 Map files (verified against the reference
    // Python decoder), not merely the local decoder.
    out[index] = ((longKey[source] << shift) | (longKey[source] >> shift)) & 0xff;
  }
  return out;
}

function qmc2Hash(key) {
  let hash = 1;
  for (const value of key) {
    if (value === 0) continue;
    const next = Math.imul(hash, value) >>> 0;
    if (next === 0 || next <= hash) break;
    hash = next;
  }
  return hash;
}

function qmcSegmentKey(segment, seed, hash) {
  if (!seed) return 0;
  return Math.trunc(hash / ((segment + 1) * seed) * 100);
}

function rc4Transform(input, masterKey) {
  const key = masterKey;
  const size = key.length;
  const state = Uint16Array.from({ length: size }, (_, index) => index & 0xff);
  let j = 0;
  for (let index = 0; index < size; index += 1) {
    j = (j + state[index] + key[index % size]) % size;
    const swapped = state[index];
    state[index] = state[j];
    state[j] = swapped;
  }
  let first = 0;
  let second = 0;
  const nextByte = () => {
    first = (first + 1) % size;
    second = (second + state[first]) % size;
    const swapped = state[first];
    state[first] = state[second];
    state[second] = swapped;
    return state[(state[first] + state[second]) % size];
  };
  const hash = qmc2Hash(key);
  const keyStream = new Uint8Array(0x1400 + 512);
  for (let index = 0; index < keyStream.length; index += 1) keyStream[index] = nextByte();
  const out = new Uint8Array(input.length);
  let start = 0;
  let position = 0;
  if (position < 0x80) {
    const take = Math.min(0x80, input.length);
    for (let index = 0; index < take; index += 1) {
      out[index] = input[index] ^ key[qmcSegmentKey(index, key[index % size], hash) % size];
    }
    start += take;
    position += take;
  }
  while (start < input.length) {
    const segment = Math.floor(position / 0x1400);
    const blockOffset = position % 0x1400;
    const seed = key[segment % size];
    const skip = qmcSegmentKey(segment, seed, hash) & 0x1ff;
    const take = Math.min(0x1400 - blockOffset, input.length - start);
    for (let index = 0; index < take; index += 1) {
      out[start + index] = input[start + index] ^ keyStream[skip + blockOffset + index];
    }
    start += take;
    position += take;
  }
  return out;
}

function qmc2Transform(plain, masterKey) {
  return masterKey.length <= 300
    ? qmc1Transform(plain, compressQmcMapKey(masterKey))
    : rc4Transform(plain, masterKey);
}

const TEA_DELTA = 0x9e3779b9;

function teaMix(value, sum, key1, key2) {
  const left = ((((value << 4) >>> 0) + key1) >>> 0);
  const right = (((value >>> 5) + key2) >>> 0);
  const middle = ((sum + value) >>> 0);
  return (left ^ middle ^ right) >>> 0;
}

function teaEncryptBlock(hi, lo, words) {
  let high = hi >>> 0;
  let low = lo >>> 0;
  let sum = 0;
  for (let round = 0; round < 16; round += 1) {
    sum = (sum + TEA_DELTA) >>> 0;
    high = (high + teaMix(low, sum, words[0], words[1])) >>> 0;
    low = (low + teaMix(high, sum, words[2], words[3])) >>> 0;
  }
  return { high, low };
}

function teaCbcEncrypt(plaintext, key16, salt = Buffer.alloc(10)) {
  const words = [key16.readUInt32BE(0), key16.readUInt32BE(4), key16.readUInt32BE(8), key16.readUInt32BE(12)];
  const baseLength = 10 + plaintext.length;
  const padLength = (8 - (baseLength & 7)) & 7;
  const headerLength = 1 + padLength + 2;
  const outLength = baseLength + padLength;
  const header = Buffer.alloc(16);
  salt.copy(header, 0, 0, Math.min(headerLength, salt.length));
  header[0] = (header[0] & ~7) | padLength;
  const copyLength = Math.min(16 - headerLength, plaintext.length);
  plaintext.copy(header, headerLength, 0, copyLength);
  let rest = plaintext.subarray(copyLength);
  let iv1High = 0;
  let iv1Low = 0;
  let iv2High = 0;
  let iv2Low = 0;
  const out = Buffer.alloc(outLength);
  const roundEncrypt = (block, position) => {
    const high = block.readUInt32BE(0);
    const low = block.readUInt32BE(4);
    const nextHigh = (high ^ iv1High) >>> 0;
    const nextLow = (low ^ iv1Low) >>> 0;
    const encrypted = teaEncryptBlock(nextHigh, nextLow, words);
    const outHigh = (encrypted.high ^ iv2High) >>> 0;
    const outLow = (encrypted.low ^ iv2Low) >>> 0;
    iv1High = outHigh;
    iv1Low = outLow;
    iv2High = nextHigh;
    iv2Low = nextLow;
    out.writeUInt32BE(outHigh, position);
    out.writeUInt32BE(outLow, position + 4);
  };
  roundEncrypt(header.subarray(0, 8), 0);
  roundEncrypt(header.subarray(8, 16), 8);
  let position = 16;
  while (rest.length >= 8) {
    roundEncrypt(rest.subarray(0, 8), position);
    rest = rest.subarray(8);
    position += 8;
  }
  if (rest.length) {
    const padded = Buffer.alloc(8);
    rest.copy(padded);
    roundEncrypt(padded, position);
  }
  return out.subarray(0, outLength);
}

function simpleKey8() {
  const out = new Uint8Array(8);
  for (let index = 0; index < 8; index += 1) {
    const value = Math.abs(Math.tan(Math.fround(106 + Math.fround(Math.fround(index * Math.fround(0.1))))));
    out[index] = Math.max(0, Math.min(Math.trunc(Math.fround(Math.fround(value) * 100)), 255));
  }
  return out;
}

const TEA_KEY1 = Buffer.from([
  0x33,0x38,0x36,0x5A,0x4A,0x59,0x21,0x40,0x23,0x2A,0x24,0x25,0x5E,0x26,0x29,0x28
]);
const TEA_KEY2 = Buffer.from([
  0x2A,0x2A,0x23,0x21,0x28,0x23,0x24,0x25,0x26,0x5E,0x61,0x31,0x63,0x5A,0x2C,0x54
]);

function makeEkeyV1(masterKey, salt = Buffer.alloc(10)) {
  const header = masterKey.subarray(0, 8);
  const teaKey = Buffer.alloc(16);
  const simple = simpleKey8();
  for (let index = 0; index < 8; index += 1) {
    teaKey[index * 2] = simple[index];
    teaKey[index * 2 + 1] = header[index];
  }
  const cipher = teaCbcEncrypt(masterKey.subarray(8), teaKey, salt);
  return Buffer.concat([header, cipher]).toString('base64');
}

const EKEY_V2_PREFIX = Buffer.from('QQMusic EncV2,Key:', 'utf8').toString('base64');

function makeEkeyV2(masterKey, salt = Buffer.alloc(10)) {
  const inner = Buffer.from(makeEkeyV1(masterKey, salt), 'utf8');
  let layer = teaCbcEncrypt(inner, TEA_KEY2, salt);
  layer = teaCbcEncrypt(layer, TEA_KEY1, salt);
  return EKEY_V2_PREFIX + layer.toString('base64');
}

function qtagFooter(ekey, resourceId = 1) {
  const csv = Buffer.from(`${ekey},${resourceId},2`, 'utf8');
  return Buffer.concat([csv, u32be(csv.length), Buffer.from('QTag', 'latin1')]);
}

// KGM reference constants (must match music_unlock/formats/kgm.py) ----------

const REF_KGM_MAGIC = [0x7C,0xD5,0x32,0xEB,0x86,0x02,0x7F,0x4B,0xA8,0xAF,0xA6,0x8E,0x0F,0xFF,0x99,0x14];
const REF_VPR_MAGIC = [0x05,0x28,0xBC,0x96,0xE9,0xE4,0x5A,0x43,0x91,0xAA,0xBD,0xD0,0x7A,0xF5,0x36,0x31];
const REF_MEND_TABLE = [
  0xB8,0xD5,0x3D,0xB2,0xE9,0xAF,0x78,0x8C,0x83,0x33,0x71,0x51,0x76,0xA0,0xCD,0x37,
  0x2F,0x3E,0x35,0x8D,0xA9,0xBE,0x98,0xB7,0xE7,0x8C,0x22,0xCE,0x5A,0x61,0xDF,0x68,
  0x69,0x89,0xFE,0xA5,0xB6,0xDE,0xA9,0x77,0xFC,0xC8,0xBD,0xBD,0xE5,0x6D,0x3E,0x5A,
  0x36,0xEF,0x69,0x4E,0xBE,0xE1,0xE9,0x66,0x1C,0xF3,0xD9,0x02,0xB6,0xF2,0x12,0x9B,
  0x44,0xD0,0x6F,0xB9,0x35,0x89,0xB6,0x46,0x6D,0x73,0x82,0x06,0x69,0xC1,0xED,0xD7,
  0x85,0xC2,0x30,0xDF,0xA2,0x62,0xBE,0x79,0x2D,0x62,0x62,0x3D,0x0D,0x7E,0xBE,0x48,
  0x89,0x23,0x02,0xA0,0xE4,0xD5,0x75,0x51,0x32,0x02,0x53,0xFD,0x16,0x3A,0x21,0x3B,
  0x16,0x0F,0xC3,0xB2,0xBB,0xB3,0xE2,0xBA,0x3A,0x3D,0x13,0xEC,0xF6,0x01,0x45,0x84,
  0xA5,0x70,0x0F,0x93,0x49,0x0C,0x64,0xCD,0x31,0xD5,0xCC,0x4C,0x07,0x01,0x9E,0x00,
  0x1A,0x23,0x90,0xBF,0x88,0x1E,0x3B,0xAB,0xA6,0x3E,0xC4,0x73,0x47,0x10,0x7E,0x3B,
  0x5E,0xBC,0xE3,0x00,0x84,0xFF,0x09,0xD4,0xE0,0x89,0x0F,0x5B,0x58,0x70,0x4F,0xFB,
  0x65,0xD8,0x5C,0x53,0x1B,0xD3,0xC8,0xC6,0xBF,0xEF,0x98,0xB0,0x50,0x4F,0x0F,0xEA,
  0xE5,0x83,0x58,0x8C,0x28,0x2C,0x84,0x67,0xCD,0xD0,0x9E,0x47,0xDB,0x27,0x50,0xCA,
  0xF4,0x63,0x63,0xE8,0x97,0x7F,0x1B,0x4B,0x0C,0xC2,0xC1,0x21,0x4C,0xCC,0x58,0xF5,
  0x94,0x52,0xA3,0xF3,0xD3,0xE0,0x68,0xF4,0x00,0x23,0xF3,0x5E,0x0A,0x7B,0x93,0xDD,
  0xAB,0x12,0xB2,0x13,0xE8,0x84,0xD7,0xA7,0x9F,0x0F,0x32,0x4C,0x55,0x1D,0x04,0x36,
  0x52,0xDC,0x03,0xF3,0xF9,0x4E,0x42,0xE9,0x3D,0x61,0xEF,0x7C,0xB6,0xB3,0x93,0x50
];

function buildKgmHeaderOnly({ version = 3, audioOffset = 1024, audioLength = 64, cryptoTest = Array.from({ length: 16 }, (_, index) => index) } = {}) {
  const header = Buffer.alloc(1024);
  Buffer.from(REF_KGM_MAGIC).copy(header, 0);
  header.writeUInt32LE(audioOffset >>> 0, 0x10);
  header.writeUInt32LE(version >>> 0, 0x14);
  header.writeUInt32LE(1, 0x18);
  Buffer.from(cryptoTest).copy(header, 0x1c);
  return Buffer.concat([header, Buffer.alloc(audioLength)]);
}

// KWM -----------------------------------------------------------------------

function buildKwm(plain, key = Buffer.from(Array.from({ length: 32 }, (_, index) => index + 1))) {
  const header = Buffer.alloc(1024);
  header.write('yeelion-kuwo', 0, 'latin1');
  const audio = Buffer.alloc(plain.length);
  for (let index = 0; index < plain.length; index += 1) audio[index] = plain[index] ^ key[index & 31];
  return Buffer.concat([header, audio]);
}

// ---------------------------------------------------------------------------
// HTTP server + Playwright wiring
// ---------------------------------------------------------------------------

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.xz': 'application/octet-stream'
};
let keyRequests = 0;
const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (pathname === '/vendor/kugou_key.xz') keyRequests += 1;
  const file = resolve(root, pathname === '/' ? 'index.html' : `.${pathname}`);
  if (!file.startsWith(root + '\\') && !file.startsWith(root + '/')) {
    response.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    response.setHeader('Content-Type', mime[extname(file).toLowerCase()] || 'application/octet-stream');
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
});
const errors = [];
const LICENSE_INIT = () => {
  localStorage.setItem('six-days-license-session-v1', JSON.stringify({
    hash: '555270e139c54622721de2bf6d2ac89014a3d3376a97c14bbe0110abfc9723cf'
  }));
};

async function openApp(page) {
  await page.addInitScript(LICENSE_INIT);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
      errors.push(message.text());
    }
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() =>
    typeof decryptLocalEncryptedFile === 'function' &&
    typeof loadLocalKugouPublicKey === 'function' &&
    document.getElementById('app-build-info')?.textContent === '网页版',
    null,
    { timeout: 30000 }
  );
}

async function installPageHarness(page) {
  await page.evaluate(() => {
    window.__localUnlockTest = (() => {
      const decodeBase64 = value => Uint8Array.from(atob(value || ''), character => character.charCodeAt(0));
      async function decrypt(name, bytes) {
        const file = new File([bytes], name, { type: 'application/octet-stream' });
        try {
          const result = await decryptLocalEncryptedFile(file);
          return { result };
        } catch (error) {
          return { error: { message: error?.message || String(error), code: error?.code || '' } };
        }
      }
      async function summarize(outcome, plain, expectedCover) {
        if (outcome.error) return { error: outcome.error, hasResult: false };
        const result = outcome.result;
        let mismatch = -1;
        if (result.bytes.length !== plain.length) {
          mismatch = Math.min(result.bytes.length, plain.length);
        } else {
          for (let index = 0; index < plain.length; index += 1) {
            if (result.bytes[index] !== plain[index]) {
              mismatch = index;
              break;
            }
          }
        }
        let cover;
        if (expectedCover) {
          const actual = result.coverBlob ? new Uint8Array(await result.coverBlob.arrayBuffer()) : null;
          cover = {
            hasCover: Boolean(actual),
            matches: Boolean(actual) && actual.length === expectedCover.length &&
              actual.every((value, index) => value === expectedCover[index]),
            mime: result.coverBlob?.type || '',
            length: actual?.length || 0
          };
        } else {
          cover = { hasCover: Boolean(result.coverBlob) };
        }
        return {
          error: null,
          hasResult: true,
          byteLength: result.bytes.length,
          expectedByteLength: plain.length,
          mismatch,
          container: result.container,
          source: result.source,
          encryptedFormat: result.encryptedFormat,
          title: result.title,
          artist: result.artist,
          album: result.album,
          fileName: result.fileName,
          mime: result.file?.type || '',
          cover
        };
      }
      async function runCase(spec) {
        const bytes = decodeBase64(spec.encryptedB64);
        const outcome = await decrypt(spec.name, bytes);
        const plain = decodeBase64(spec.plainB64);
        const cover = spec.coverB64 ? decodeBase64(spec.coverB64) : null;
        return summarize(outcome, plain, cover);
      }
      function writeU32LE(target, offset, value) {
        target[offset] = value & 0xff;
        target[offset + 1] = (value >>> 8) & 0xff;
        target[offset + 2] = (value >>> 16) & 0xff;
        target[offset + 3] = (value >>> 24) & 0xff;
      }
      function kgmScramble(value) {
        return (value ^ ((value & 0x0f) << 4)) & 0xff;
      }
      function kgmInverse(value, xor) {
        const low = value & 0x0f;
        const high = (value >> 4) & 0x0f;
        return ((((high ^ low) << 4) | low) ^ xor) & 0xff;
      }
      async function runKgmCase(spec) {
        const plain = decodeBase64(spec.plainB64);
        const magic = Uint8Array.from(spec.magic);
        const mend = Uint8Array.from(spec.mend);
        const cryptoTest = Uint8Array.from(spec.cryptoTest);
        const encryptionTest = Uint8Array.from(spec.encryptTest || spec.cryptoTest);
        const ownKey = new Uint8Array(17);
        ownKey.set(encryptionTest, 0);
        const audioOffset = spec.audioOffset ?? 1024;
        const cryptoVersion = spec.cryptoVersion ?? 3;
        let audio;
        if (plain.length) {
          const publicKey = await loadLocalKugouPublicKey();
          audio = new Uint8Array(plain.length);
          for (let index = 0; index < plain.length; index += 1) {
            const blockIndex = index >> 4;
            if (blockIndex >= publicKey.length) throw new Error('test public key exhausted');
            const xormask = kgmScramble((publicKey[blockIndex] ^ mend[index % mend.length]) & 0xff);
            audio[index] = kgmInverse(plain[index] ^ xormask, ownKey[index % 17]);
          }
        } else {
          audio = new Uint8Array(64);
        }
        const header = new Uint8Array(1024);
        header.set(magic, 0);
        writeU32LE(header, 0x10, audioOffset);
        writeU32LE(header, 0x14, cryptoVersion);
        writeU32LE(header, 0x18, 1);
        header.set(cryptoTest, 0x1c);
        const blob = new Uint8Array(1024 + audio.length);
        blob.set(header, 0);
        blob.set(audio, 1024);
        const outcome = await decrypt(spec.name, blob);
        return summarize(outcome, plain, null);
      }
      return { runCase, runKgmCase, decrypt };
    })();
  });
}

async function runCase(page, name, encrypted, plain, options = {}) {
  return page.evaluate(spec => window.__localUnlockTest.runCase(spec), {
    name,
    encryptedB64: b64(encrypted),
    plainB64: b64(plain || Buffer.alloc(0)),
    coverB64: options.cover ? b64(options.cover) : ''
  });
}

async function runKgmCase(page, spec) {
  return page.evaluate(argument => window.__localUnlockTest.runKgmCase(argument), {
    name: spec.name,
    plainB64: b64(spec.plain || Buffer.alloc(0)),
    magic: spec.magic === 'vpr' ? REF_VPR_MAGIC : REF_KGM_MAGIC,
    mend: REF_MEND_TABLE,
    cryptoTest: spec.cryptoTest || Array.from({ length: 16 }, (_, index) => index),
    encryptTest: spec.encryptTest,
    audioOffset: spec.audioOffset,
    cryptoVersion: spec.cryptoVersion
  });
}

function expectSuccess(result, label) {
  assert.equal(result.error, null, `${label}: unexpected error ${result.error?.code || ''} ${result.error?.message || ''}`);
  assert.equal(result.hasResult, true, `${label}: no decoded result`);
}
function expectBytes(result, plain, label) {
  assert.equal(result.expectedByteLength, plain.length, `${label}: expected length mismatch`);
  assert.equal(result.byteLength, plain.length, `${label}: decoded length mismatch`);
  assert.equal(result.mismatch, -1, `${label}: decoded byte mismatch at ${result.mismatch}`);
}
function expectError(result, code, pattern, label) {
  assert.equal(result.hasResult, false, `${label}: unexpectedly decoded`);
  assert.equal(result.error?.code, code, `${label}: expected ${code}, got ${JSON.stringify(result.error)}`);
  if (pattern) assert.match(result.error?.message || '', pattern, `${label}: error message`);
}

async function ekeyState(page) {
  return page.evaluate(() => {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem('musicsquare-app-settings-v1') || '{}');
    } catch {}
    return {
      setting: appSettings.qmcEkey,
      saved: saved.qmcEkey,
      input: document.getElementById('qmc-ekey-input')?.value ?? null
    };
  });
}

// ---------------------------------------------------------------------------
// Test cases
// ---------------------------------------------------------------------------

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
  await openApp(page);
  await installPageHarness(page);

  const boot = await page.evaluate(() => ({
    xzAvailable: typeof globalThis['xz-decompress']?.XzReadableStream === 'function',
    ekeyInputExists: Boolean(document.getElementById('qmc-ekey-input')),
    ekeyDefault: appSettings.qmcEkey,
    keyPromiseNull: localKugouPublicKeyPromise === null,
    encryptedExtKgmFlac: isEncryptedLocalMusicName('song.kgm.flac'),
    encryptedExtVprFlac: isEncryptedLocalMusicName('song.vpr.flac'),
    encryptedExtKgg: isEncryptedLocalMusicName('song.kgg')
  }));
  assert.equal(boot.xzAvailable, true, 'xz-decompress UMD global should expose XzReadableStream');
  assert.equal(boot.ekeyInputExists, true, 'EKey settings input should exist');
  assert.equal(boot.ekeyDefault, '', 'EKey should default to empty');
  assert.equal(boot.keyPromiseNull, true, 'public key must not be loaded at startup');
  assert.equal(boot.encryptedExtKgmFlac, true);
  assert.equal(boot.encryptedExtVprFlac, true);
  assert.equal(boot.encryptedExtKgg, true);
  assert.equal(keyRequests, 0, 'no public key request should happen at startup');
  console.log('PASS startup: xz-decompress loaded, EKey input present, Kugou key lazy');

  // --- NCM -----------------------------------------------------------------
  {
    const plain = makePlain(6000, 101);
    const cover = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
    const meta = { format: 'mp3', musicId: 1, musicName: '测试歌', artist: [['测试歌手', 1]], album: '测试专辑' };
    const blob = buildNcm(plain, Buffer.from('0123456789abcdef', 'utf8'), meta, cover);
    const result = await runCase(page, 'ncm-cover.ncm', blob, plain, { cover });
    expectSuccess(result, 'NCM');
    expectBytes(result, plain, 'NCM');
    assert.equal(result.container, 'mp3');
    assert.equal(result.source, 'ncm');
    assert.equal(result.encryptedFormat, '网易云 NCM');
    assert.equal(result.title, '测试歌');
    assert.equal(result.artist, '测试歌手');
    assert.equal(result.album, '测试专辑');
    assert.equal(result.fileName, 'ncm-cover.mp3');
    assert.equal(result.mime, 'audio/mpeg');
    assert.equal(result.cover.hasCover, true, 'NCM cover should be extracted');
    assert.equal(result.cover.matches, true, 'NCM cover bytes should match');
    assert.equal(result.cover.mime, 'image/png');
    assert.equal(result.cover.length, cover.length);
    console.log('PASS NCM: audio, container, metadata, cover');
  }
  {
    const plain = makePlain(5000, 102);
    const meta = { format: 'mp3', musicName: '无封面', artist: [['无封面歌手', 1]], album: '无封面专辑' };
    const blob = buildNcm(plain, Buffer.from('abcdefghijklmnop', 'utf8'), meta, null);
    const result = await runCase(page, 'ncm-nocover.ncm', blob, plain);
    expectSuccess(result, 'NCM no cover');
    expectBytes(result, plain, 'NCM no cover');
    assert.equal(result.cover.hasCover, false, 'NCM without cover should not fabricate cover');
    assert.equal(result.title, '无封面');
    console.log('PASS NCM: no-cover variant');
  }

  // --- QMC v1 --------------------------------------------------------------
  {
    const plain = makePlain(5000, 201);
    const blob = qmc1Transform(plain, REF_QMC_V1_KEY);
    const result = await runCase(page, 'v1-small.bkcmp3', blob, plain);
    expectSuccess(result, 'QMC v1 small');
    expectBytes(result, plain, 'QMC v1 small');
    assert.equal(result.container, 'mp3');
    assert.equal(result.source, 'qmc-v1');
    assert.equal(result.fileName, 'v1-small.mp3');
    console.log('PASS QMC v1: small .bkcmp3');
  }
  {
    const plain = makePlain(0x9000 + 37, 202);
    const blob = qmc1Transform(plain, REF_QMC_V1_KEY);
    const result = await runCase(page, 'v1-large.tkm', blob, plain);
    expectSuccess(result, 'QMC v1 >0x7FFF');
    expectBytes(result, plain, 'QMC v1 >0x7FFF');
    assert.equal(result.source, 'qmc-v1');
    console.log('PASS QMC v1: large file beyond 0x7FFF boundary');
  }

  // --- QMC v2 Map QTag -----------------------------------------------------
  {
    const master = Buffer.from(Array.from({ length: 24 }, (_, index) => index));
    const ekey = makeEkeyV1(master);
    const plain = makePlain(6000, 203);
    const blob = Buffer.concat([qmc2Transform(plain, master), qtagFooter(ekey, 1)]);
    const result = await runCase(page, 'map-qtag.mflac', blob, plain);
    expectSuccess(result, 'QMC v2 Map QTag');
    expectBytes(result, plain, 'QMC v2 Map QTag');
    assert.equal(result.container, 'mp3');
    assert.equal(result.source, 'qmc-v2:QTag');
    assert.equal(result.encryptedFormat, 'QQ 音乐 QMC v2 QTag');
    console.log('PASS QMC v2: Map stream + embedded QTag EKey');
  }

  // --- QMC v2 Map PcV1Legacy ----------------------------------------------
  {
    const master = Buffer.from('map-key-0123456789abcdef', 'utf8');
    const ekey = makeEkeyV1(master);
    const plain = makePlain(6000, 204);
    const ekeyBytes = Buffer.from(ekey, 'latin1');
    const blob = Buffer.concat([qmc2Transform(plain, master), ekeyBytes, u32le(ekeyBytes.length)]);
    const result = await runCase(page, 'map-legacy.mgg', blob, plain);
    expectSuccess(result, 'QMC v2 PcV1Legacy');
    expectBytes(result, plain, 'QMC v2 PcV1Legacy');
    assert.equal(result.source, 'qmc-v2:PcV1Legacy');
    console.log('PASS QMC v2: classic PC legacy EKey footer');
  }

  // --- QMC v2 RC4 (EKey v2, multi-segment) ---------------------------------
  {
    const master = Buffer.from(Array.from({ length: 512 }, (_, index) => (index * 7 + 3) & 0xff));
    const ekey = makeEkeyV2(master);
    assert.equal(ekey.startsWith(EKEY_V2_PREFIX), true, 'EKey v2 fixture should carry EncV2 prefix');
    const plain = makePlain(0x5000, 205);
    const blob = Buffer.concat([qmc2Transform(plain, master), qtagFooter(ekey, 1)]);
    const result = await runCase(page, 'rc4.mflac', blob, plain);
    expectSuccess(result, 'QMC v2 RC4');
    expectBytes(result, plain, 'QMC v2 RC4');
    assert.equal(result.source, 'qmc-v2:QTag');
    assert.equal(result.encryptedFormat, 'QQ 音乐 QMC v2 QTag');
    console.log('PASS QMC v2: RC4 stream + double-layer EKey v2, multi-segment');
  }

  // --- STag with manual EKey ------------------------------------------------
  let stagBlob;
  let stagPlain;
  let stagEkey;
  {
    const master = Buffer.from(Array.from({ length: 24 }, (_, index) => index));
    stagEkey = makeEkeyV1(master);
    stagPlain = makePlain(7000, 206);
    const csv = Buffer.from('123,2,003TestMid', 'utf8');
    stagBlob = Buffer.concat([
      qmc2Transform(stagPlain, master),
      csv,
      u32be(csv.length),
      Buffer.from('STag', 'latin1')
    ]);
    const missing = await runCase(page, 'stag.mflac', stagBlob, stagPlain);
    expectError(missing, 'LOCAL_QMC_KEY_MISSING', /EKey/, 'STag without EKey');
    assert.match(missing.error.message, /STag/, 'STag error should name the footer kind');
    assert.match(missing.error.message, /QQ 音乐 EKey/, 'STag error should point to EKey setting');
    console.log('PASS QMC v2 STag: clear error without EKey');
  }
  {
    await page.locator('#playlist-settings-btn').click();
    await page.waitForFunction(() => document.getElementById('settings-modal').classList.contains('show'));
    await page.locator('#qmc-ekey-input').scrollIntoViewIfNeeded();
    await page.locator('#qmc-ekey-input').fill(stagEkey);
    const state = await ekeyState(page);
    assert.equal(state.setting, stagEkey, 'appSettings.qmcEkey should save normalized EKey');
    assert.equal(state.saved, stagEkey, 'EKey should persist in localStorage app settings');
    assert.equal(state.input, stagEkey, 'EKey input should hold the pasted value');

    const result = await runCase(page, 'stag.mflac', stagBlob, stagPlain);
    expectSuccess(result, 'STag manual EKey');
    expectBytes(result, stagPlain, 'STag manual EKey');
    assert.equal(result.source, 'qmc-v2:STag');
    assert.match(result.encryptedFormat, /手动 EKey/, 'manual EKey should be visible in format label');
    console.log('PASS QMC v2 STag: manual EKey decodes audio and persists setting');
  }
  {
    await page.locator('#qmc-ekey-input').fill('not-base64!!!');
    const invalid = await runCase(page, 'stag.mflac', stagBlob, stagPlain);
    expectError(invalid, 'LOCAL_QMC_KEY_INVALID', /Base64/, 'invalid manual EKey');
    assert.match(invalid.error.message, /EKey/, 'invalid EKey error should mention EKey');
    await page.locator('#qmc-ekey-input').fill('');
    const cleared = await runCase(page, 'stag.mflac', stagBlob, stagPlain);
    expectError(cleared, 'LOCAL_QMC_KEY_MISSING', /EKey/, 'STag after clearing EKey');
    console.log('PASS QMC v2 STag: invalid EKey rejected, clearing restores missing-key error');
  }
  {
    await page.locator('#qmc-ekey-input').fill(stagEkey);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() =>
      typeof decryptLocalEncryptedFile === 'function' &&
      document.getElementById('app-build-info')?.textContent === '网页版',
      null,
      { timeout: 30000 }
    );
    await page.waitForFunction(ekey => document.getElementById('qmc-ekey-input')?.value === ekey, stagEkey);
    await installPageHarness(page);
    const state = await ekeyState(page);
    assert.equal(state.setting, stagEkey, 'EKey should be restored from saved settings after reload');
    assert.equal(state.input, stagEkey, 'EKey input should be restored after reload');
    const result = await runCase(page, 'stag.mflac', stagBlob, stagPlain);
    expectSuccess(result, 'STag after reload');
    expectBytes(result, stagPlain, 'STag after reload');
    console.log('PASS EKey setting: persisted across page reload and restored to input');
  }

  // --- KWM -----------------------------------------------------------------
  {
    const plain = Buffer.concat([Buffer.alloc(64), FIXTURE_MP3]);
    const blob = buildKwm(plain);
    const result = await runCase(page, 'kwm-zeros.kwm', blob, plain);
    expectSuccess(result, 'KWM');
    expectBytes(result, plain, 'KWM');
    assert.equal(result.container, 'mp3');
    assert.equal(result.source, 'kwm');
    assert.equal(result.fileName, 'kwm-zeros.mp3');
    console.log('PASS KWM: leading-zero audio and roundtrip');
  }

  // --- KGM / KGMA / VPR ----------------------------------------------------
  assert.equal(keyRequests, 0, 'public key must still be unloaded before the first KGM file');
  {
    const plain = makePlain(4096, 301);
    const result = await runKgmCase(page, { name: 'kgm-small.kgm', plain, magic: 'kgm', cryptoVersion: 3 });
    expectSuccess(result, 'KGM small');
    expectBytes(result, plain, 'KGM small');
    assert.equal(result.container, 'mp3');
    assert.equal(result.source, 'kgm-v3');
    assert.equal(result.encryptedFormat, '酷狗音乐 KGM');
    assert.equal(result.fileName, 'kgm-small.mp3');
    assert.equal(result.title, '', 'KGM has no metadata');
    assert.equal(result.artist, '', 'KGM has no metadata');
    assert.equal(result.album, '', 'KGM has no metadata');
    assert.equal(keyRequests, 1, 'first KGM decode should fetch the public key exactly once');
    console.log('PASS KGM: small file, metadata-free, container sniffed, public key fetched lazily');
  }
  {
    const plain = makePlain(4096 + 200000, 302);
    const result = await runKgmCase(page, { name: 'kgma-large.kgma', plain, magic: 'kgm', cryptoVersion: 4 });
    expectSuccess(result, 'KGMA large');
    expectBytes(result, plain, 'KGMA large');
    assert.equal(result.source, 'kgm-v4');
    assert.equal(result.encryptedFormat, '酷狗音乐 KGMA');
    assert.equal(result.container, 'mp3');
    console.log(`PASS KGMA: large file (${plain.length} bytes) decrypted`);
  }
  {
    const plain = makePlain(4096, 303);
    const result = await runKgmCase(page, { name: 'vpr-small.vpr', plain, magic: 'vpr', cryptoVersion: 3 });
    expectSuccess(result, 'VPR');
    expectBytes(result, plain, 'VPR');
    assert.equal(result.encryptedFormat, '酷狗音乐 VPR');
    assert.equal(result.source, 'kgm-v3');
    assert.equal(result.container, 'mp3');
    console.log('PASS VPR: VPR magic and format label');
  }
  {
    const plain = makePlain(4096, 304);
    const result = await runKgmCase(page, { name: 'double.kgm.flac', plain, magic: 'kgm', cryptoVersion: 3 });
    expectSuccess(result, 'KGM .kgm.flac');
    expectBytes(result, plain, 'KGM .kgm.flac');
    assert.equal(result.fileName, 'double.mp3', '.kgm.flac double extension should produce a clean output name');
    console.log('PASS KGM: .kgm.flac double-extension detection');
  }
  {
    const plain = makePlain(4096, 305);
    const result = await runKgmCase(page, { name: 'double.vpr.flac', plain, magic: 'vpr', cryptoVersion: 3 });
    expectSuccess(result, 'VPR .vpr.flac');
    expectBytes(result, plain, 'VPR .vpr.flac');
    assert.equal(result.fileName, 'double.mp3');
    assert.equal(result.encryptedFormat, '酷狗音乐 VPR');
    console.log('PASS VPR: .vpr.flac double-extension detection');
  }
  {
    const plain = makePlain(4096, 306);
    const result = await runKgmCase(page, {
      name: 'corrupt.kgm',
      plain,
      magic: 'kgm',
      cryptoVersion: 3,
      cryptoTest: Array.from({ length: 16 }, (_, index) => index),
      encryptTest: Array.from({ length: 16 }, (_, index) => 255 - index)
    });
    expectError(result, 'LOCAL_KGM_INVALID', /解密失败/, 'corrupt KGM self-test key');
    console.log('PASS KGM: corrupted crypto_test rejected as decryption failure');
  }
  {
    const result = await runKgmCase(page, {
      name: 'v5.kgm',
      plain: Buffer.alloc(0),
      magic: 'kgm',
      cryptoVersion: 5,
      audioOffset: 1024
    });
    expectError(result, 'LOCAL_KGM_UNSUPPORTED', /KGG/, 'KGM header crypto_version 5');
    assert.match(result.error.message, /v5/, 'v5 rejection should name the version');
    console.log('PASS KGM: crypto_version 5 rejected with KGG/v5 message');
  }
  {
    const result = await runCase(page, 'v5.kgg', Buffer.from('KGG-like bytes'), Buffer.alloc(0));
    expectError(result, 'LOCAL_KGM_UNSUPPORTED', /KGG/, '.kgg extension');
    console.log('PASS KGG: .kgg extension rejected with clear unsupported message');
  }
  {
    const result = await runKgmCase(page, {
      name: 'offset.kgm',
      plain: Buffer.alloc(0),
      magic: 'kgm',
      cryptoVersion: 3,
      audioOffset: 0
    });
    expectError(result, 'LOCAL_KGM_INVALID', /偏移/, 'invalid audio offset');
    console.log('PASS KGM: invalid audio offset rejected');
  }
  {
    const keyInfo = await page.evaluate(async () => {
      const first = await loadLocalKugouPublicKey();
      const second = await loadLocalKugouPublicKey();
      return {
        length: first.length,
        sameReference: first === second,
        cachedPromise: localKugouPublicKeyPromise !== null
      };
    });
    assert.equal(keyInfo.length, 73155904, 'decompressed Kugou public key should be 73,155,904 bytes');
    assert.equal(keyInfo.sameReference, true, 'public key should be cached as a single Uint8Array');
    assert.equal(keyInfo.cachedPromise, true);
    assert.equal(keyRequests, 1, 'public key should be fetched only once across all KGM decodes');
    console.log('PASS Kugou key: 73,155,904 bytes, cached in memory, single fetch');
  }

  // --- Rejections -----------------------------------------------------------
  {
    const ncmGarbage = Buffer.alloc(128, 0x41);
    const result = await runCase(page, 'garbage.ncm', ncmGarbage, Buffer.alloc(0));
    expectError(result, 'LOCAL_NCM_INVALID', /NCM/, 'garbage NCM');
    console.log('PASS reject: garbage .ncm');
  }
  {
    const result = await runCase(page, 'garbage.kgm', Buffer.alloc(900, 0x42), Buffer.alloc(0));
    expectError(result, 'LOCAL_KGM_INVALID', /KGM\/KGMA\/VPR/, 'garbage KGM');
    console.log('PASS reject: garbage .kgm');
  }
  {
    const result = await runCase(page, 'short.kwm', Buffer.from('short'), Buffer.alloc(0));
    expectError(result, 'LOCAL_KWM_INVALID', /KWM/, 'short KWM');
    console.log('PASS reject: short .kwm');
  }
  {
    const result = await runCase(page, 'garbage.mflac', Buffer.alloc(2048, 0x43), Buffer.alloc(0));
    expectError(result, 'LOCAL_QMC_KEY_MISSING', /QMC/, 'garbage QMC v2');
    console.log('PASS reject: garbage .mflac with no EKey footer');
  }
  {
    const result = await runCase(page, 'plain.mp3', FIXTURE_MP3, FIXTURE_MP3);
    expectError(result, 'LOCAL_UNLOCK_UNSUPPORTED', /不是受支持的加密音乐文件/, 'plain .mp3 passed to unlocker');
    console.log('PASS reject: non-encrypted extension');
  }

  assert.equal(keyRequests, 1, 'no unexpected additional Kugou key fetches');
  if (errors.length) throw new Error(`Browser errors: ${errors.join(' | ')}`);
  console.log('PASS local unlock: all cases');

  // --- Public key unavailable fallback (separate page with blocked route) ---
  {
    const blockedPage = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
    let routeMode = '404';
    let blockedRequests = 0;
    await blockedPage.route('**/vendor/kugou_key.xz', route => {
      blockedRequests += 1;
      if (routeMode === '404') {
        route.fulfill({ status: 404, contentType: 'application/octet-stream', body: '' });
      } else {
        route.abort('failed');
      }
    });
    await openApp(blockedPage);
    await installPageHarness(blockedPage);
    const headerOnly = buildKgmHeaderOnly({ version: 3, audioOffset: 1024, audioLength: 64 });
    assert.equal(blockedRequests, 0, 'blocked page must still load the app without loading the key');
    const missing = await blockedPage.evaluate(async encryptedB64 => {
      const bytes = Uint8Array.from(atob(encryptedB64), character => character.charCodeAt(0));
      return window.__localUnlockTest.decrypt('blocked.kgm', bytes);
    }, b64(headerOnly));
    assert.equal(missing.error?.code, 'LOCAL_KGM_KEY_UNAVAILABLE', '404 key response should produce a clear error');
    assert.match(missing.error?.message || '', /公钥.*HTTP 404/, '404 message should mention public key and status');
    assert.equal(blockedRequests, 1);

    routeMode = 'abort';
    await blockedPage.evaluate(() => new Promise(done => setTimeout(done, 50)));
    const aborted = await blockedPage.evaluate(async encryptedB64 => {
      const bytes = Uint8Array.from(atob(encryptedB64), character => character.charCodeAt(0));
      return window.__localUnlockTest.decrypt('blocked.kgm', bytes);
    }, b64(headerOnly));
    assert.equal(aborted.error?.code, 'LOCAL_KGM_KEY_UNAVAILABLE', 'network failure should produce a clear error');
    assert.match(aborted.error?.message || '', /无法读取酷狗解密公钥/, 'network failure message should mention the public key');
    assert.equal(blockedRequests, 2);
    await blockedPage.close();
    console.log('PASS Kugou key fallback: missing/failed fetch produces clear errors and can retry');
  }

  console.log(`PASS local-unlock suite (${keyRequests} public key request(s), 0 browser errors)`);
} finally {
  await browser.close();
  server.close();
}
