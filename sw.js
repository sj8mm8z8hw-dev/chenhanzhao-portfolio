const siteRoot = decodeURIComponent(new URL(self.registration.scope).pathname);
const videoMap = new Map([
  [siteRoot + 'assets/videos/7月20日(1).mp4', {
    size: 79078050,
    parts: [
      { path: 'assets/chunks/july20-1-0.bin', size: 13179675 },
      { path: 'assets/chunks/july20-1-1.bin', size: 13179675 },
      { path: 'assets/chunks/july20-1-2.bin', size: 13179675 },
      { path: 'assets/chunks/july20-1-3.bin', size: 13179675 },
      { path: 'assets/chunks/july20-1-4.bin', size: 13179675 },
      { path: 'assets/chunks/july20-1-5.bin', size: 13179675 },
    ],
  }],
]);

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function readPartRange(part, from, to) {
  const partUrl = new URL(part.path, self.registration.scope);
  const response = await fetch(new Request(partUrl, {
    headers: { Range: `bytes=${from}-${to}` },
  }));
  if (!response.ok) throw new Error(`Media segment request failed: ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  return response.status === 206 ? data : data.slice(from, to + 1);
}

async function readVideoRange(video, from, to) {
  const pieces = [];
  let partOffset = 0;
  for (const part of video.parts) {
    const partEnd = partOffset + part.size - 1;
    const overlapStart = Math.max(from, partOffset);
    const overlapEnd = Math.min(to, partEnd);
    if (overlapStart <= overlapEnd) {
      pieces.push(await readPartRange(part, overlapStart - partOffset, overlapEnd - partOffset));
    }
    partOffset += part.size;
  }
  return new Blob(pieces, { type: 'video/mp4' });
}

function parseRange(header, total) {
  if (!header) return { from: 0, to: total - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  let from;
  let to;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    from = Math.max(0, total - suffixLength);
    to = total - 1;
  } else {
    from = Number(match[1]);
    to = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  }
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from > to || from >= total) return null;
  return { from, to, partial: true };
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;
  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) return;
  const video = videoMap.get(decodeURIComponent(requestUrl.pathname));
  if (!video) return;

  event.respondWith((async () => {
    const range = parseRange(request.headers.get('Range'), video.size);
    if (!range) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${video.size}`, 'Accept-Ranges': 'bytes' },
      });
    }
    const length = range.to - range.from + 1;
    const headers = {
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Length': String(length),
      'Content-Type': 'video/mp4',
    };
    if (range.partial) headers['Content-Range'] = `bytes ${range.from}-${range.to}/${video.size}`;
    if (request.method === 'HEAD') {
      return new Response(null, { status: range.partial ? 206 : 200, headers });
    }
    const body = await readVideoRange(video, range.from, range.to);
    return new Response(body, { status: range.partial ? 206 : 200, headers });
  })());
});
