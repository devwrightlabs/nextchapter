// NextChapter Cloudflare Pages Worker
// - Serves the built SPA via env.ASSETS with PiNet framing CSP (no X-Frame-Options)
// - Emits X-Robots-Tag: noindex, nofollow ONLY on 404 responses
// - Server-side Pi sign-in verification via GET https://api.minepi.com/v2/me
// - Free first release: no payment endpoints. Club data stays on the device.

const PINET_FRAME_ANCESTORS = "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com";

const SPA_ROUTES = new Set(['/', '/shelf', '/club', '/notes', '/share', '/support']);

function normalizePath(pathname) {
  if (pathname.length > 1) return pathname.replace(/\/+$/, '');
  return pathname;
}

function isValidSpaRoute(pathname) {
  return SPA_ROUTES.has(normalizePath(pathname));
}

function withPageHeaders(res, extra = {}) {
  const headers = new Headers(res.headers);
  headers.set('content-security-policy', PINET_FRAME_ANCESTORS);
  headers.delete('x-frame-options');
  for (const [k, v] of Object.entries(extra)) {
    if (v == null) headers.delete(k);
    else headers.set(k, v);
  }
  if (res.status === 404) headers.set('x-robots-tag', 'noindex, nofollow');
  else headers.delete('x-robots-tag');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function json(data, status = 200) {
  return withPageHeaders(
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })
  );
}

async function readJsonBody(req) {
  const text = await req.text().catch(() => '');
  if (!text || text.length > 8192) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function handleAuthPi(req) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const body = await readJsonBody(req);
  if (body && (body.email || body.password || body.gmail)) {
    return json({ error: 'Pi-only authentication. Email/password login is not supported.' }, 400);
  }
  const accessToken = body && typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
  if (!accessToken || accessToken.length > 4096) return json({ error: 'Missing Pi accessToken' }, 400);

  let res;
  try {
    res = await fetch('https://api.minepi.com/v2/me', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return json({ error: 'Pi Platform verification unavailable' }, 502);
  }
  if (res.status === 401 || res.status === 403) return json({ error: 'Invalid Pi access token' }, 401);
  if (!res.ok) return json({ error: 'Pi Platform verification failed', status: res.status }, 502);
  const data = await res.json().catch(() => null);
  const uid = data && typeof data.uid === 'string' ? data.uid.trim() : '';
  const username = data && typeof data.username === 'string' ? data.username.trim() : '';
  if (!uid || !username) return json({ error: 'Pi Platform response missing uid or username' }, 502);
  return json({ verified: true, user: { uid, username } }, 200);
}

async function handleApi(req, url) {
  const p = normalizePath(url.pathname);
  if (p === '/api/health') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json({ error: 'Method not allowed' }, 405);
    return json({ ok: true, app: 'nextchapter', release: 'free', payments: false });
  }
  if (p === '/api/auth/pi') return handleAuthPi(req);
  return json({ error: 'API route not found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      return handleApi(request, url);
    }

    if (!env || !env.ASSETS) {
      return withPageHeaders(new Response('Not found', { status: 404 }), { 'content-type': 'text/plain; charset=utf-8' });
    }

    if (/\.[a-zA-Z0-9]{1,8}$/.test(pathname)) {
      const assetRes = await env.ASSETS.fetch(request);
      const assetType = (assetRes.headers.get('content-type') || '').toLowerCase();
      const spaFallback = assetRes.status === 200 && assetType.includes('text/html') && !/\.html?$/.test(pathname);
      if (assetRes.status === 404 || spaFallback) {
        return withPageHeaders(new Response(request.method === 'HEAD' ? null : 'Not found', { status: 404 }), {
          'content-type': 'text/plain; charset=utf-8',
        });
      }
      return withPageHeaders(assetRes);
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return withPageHeaders(new Response('Method not allowed', { status: 405 }), {
        'content-type': 'text/plain; charset=utf-8',
      });
    }

    const valid = isValidSpaRoute(pathname);
    const indexRes = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin).toString(), { method: 'GET' }));
    const html = request.method === 'HEAD' ? null : await indexRes.text();
    return withPageHeaders(new Response(html, { status: valid ? 200 : 404 }), {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': valid ? 'public, max-age=0, must-revalidate' : 'no-store',
    });
  },
};
