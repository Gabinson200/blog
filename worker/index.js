/*
 * worker/index.js
 *
 * Cloudflare Worker for the blog. Every page, script and image is served
 * straight from the static assets (see wrangler.jsonc); this code only runs
 * for /api/*, the marginal notes ("marginalia") visitors write beside
 * articles marked "commentary": true in articles.json.
 *
 *   GET    /api/notes?article=<slug>  list an article's notes
 *   POST   /api/notes                 add a note (Turnstile-checked, rate-limited)
 *   DELETE /api/notes/<id>            remove a note (Authorization: Bearer <ADMIN_KEY>)
 *
 * Bindings: DB (D1), ASSETS (static files), TURNSTILE_SITE_KEY (var),
 * TURNSTILE_SECRET and ADMIN_KEY (secrets), IP_SALT (optional secret).
 */

const MAX_BODY = 1000;
const MAX_NAME = 40;
const MAX_EXCERPT = 120;
const MAX_NOTES_PER_ARTICLE = 2000;
const MAX_REQUEST_BYTES = 8192;
// Per visitor (by salted IP hash): at most `max` notes per `seconds`.
const RATE_LIMITS = [
  { seconds: 10 * 60, max: 5 },
  { seconds: 24 * 60 * 60, max: 30 }
];
// Note lists are cached at the edge this long; a write clears the cache.
const CACHE_SECONDS = 30;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (url.pathname === '/api/notes') {
        if (request.method === 'GET') return await listNotes(request, env, ctx, url);
        if (request.method === 'POST') return await addNote(request, env, ctx, url);
        return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST' });
      }

      const match = /^\/api\/notes\/(\d+)$/.exec(url.pathname);
      if (match) {
        if (request.method === 'DELETE') return await deleteNote(request, env, ctx, url, Number(match[1]));
        return json({ error: 'Method not allowed' }, 405, { Allow: 'DELETE' });
      }

      return json({ error: 'Not found' }, 404);
    } catch (error) {
      console.error(error);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  }
};

// ------------------------------------------------------------
// Handlers
// ------------------------------------------------------------

async function listNotes(request, env, ctx, url) {
  const article = url.searchParams.get('article') || '';
  if (!(await commentaryEnabled(env, url, article))) {
    return json({ error: 'This article does not take notes.' }, 404);
  }

  const cache = caches.default;
  const key = cacheKey(url, article);
  const cached = await cache.match(key);
  if (cached) return cached;

  const { results } = await env.DB
    .prepare(
      'SELECT id, block, excerpt, name, body, created_at FROM notes ' +
      'WHERE article = ? ORDER BY created_at, id'
    )
    .bind(article)
    .all();

  const response = json(
    { notes: results, siteKey: env.TURNSTILE_SITE_KEY || null },
    200,
    { 'Cache-Control': `public, max-age=0, s-maxage=${CACHE_SECONDS}` }
  );
  ctx.waitUntil(cache.put(key, response.clone()));
  return response;
}

async function addNote(request, env, ctx, url) {
  // Only this site's own pages may post.
  if (request.headers.get('Origin') !== url.origin) {
    return json({ error: 'Notes can only be posted from this site.' }, 403);
  }

  const raw = await request.text();
  if (raw.length > MAX_REQUEST_BYTES) {
    return json({ error: 'That note is too long.' }, 413);
  }

  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }

  const article = String(input.article || '');
  const block = String(input.block || '');
  const body = clean(input.body, MAX_BODY + 1, true).trim();
  const name = clean(input.name, MAX_NAME + 1, false).trim();
  const excerpt = clean(input.excerpt, MAX_EXCERPT, false).trim();
  const token = String(input.token || '');

  if (!/^[0-9a-f]{8}$/.test(block)) return json({ error: 'Invalid paragraph.' }, 400);
  if (!body) return json({ error: 'The note is empty.' }, 400);
  if (body.length > MAX_BODY) return json({ error: `Notes are limited to ${MAX_BODY} characters.` }, 400);
  if (name.length > MAX_NAME) return json({ error: `Names are limited to ${MAX_NAME} characters.` }, 400);
  if (!(await commentaryEnabled(env, url, article))) {
    return json({ error: 'This article does not take notes.' }, 404);
  }

  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!(await turnstileOk(env, token, ip))) {
    return json({ error: 'The human check failed. Please try again.' }, 403);
  }

  const now = Math.floor(Date.now() / 1000);
  const ipHash = await sha256Hex((env.IP_SALT || env.ADMIN_KEY || 'marginalia') + '|' + ip);

  const counts = await env.DB
    .prepare(
      'SELECT ' +
      RATE_LIMITS.map((_, i) => `SUM(CASE WHEN created_at > ?${i + 2} THEN 1 ELSE 0 END) AS w${i}`).join(', ') +
      ' FROM notes WHERE ip_hash = ?1'
    )
    .bind(ipHash, ...RATE_LIMITS.map(limit => now - limit.seconds))
    .first();
  if (RATE_LIMITS.some((limit, i) => (counts?.[`w${i}`] || 0) >= limit.max)) {
    return json({ error: 'You have written a lot of notes recently. Please wait a while.' }, 429);
  }

  const total = await env.DB
    .prepare('SELECT COUNT(*) AS n FROM notes WHERE article = ?')
    .bind(article)
    .first('n');
  if (total >= MAX_NOTES_PER_ARTICLE) {
    return json({ error: 'The margins of this article are full.' }, 409);
  }

  const note = await env.DB
    .prepare(
      'INSERT INTO notes (article, block, excerpt, name, body, created_at, ip_hash) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?) ' +
      'RETURNING id, block, excerpt, name, body, created_at'
    )
    .bind(article, block, excerpt, name, body, now, ipHash)
    .first();

  ctx.waitUntil(caches.default.delete(cacheKey(url, article)));
  return json({ note }, 201);
}

async function deleteNote(request, env, ctx, url, id) {
  const auth = request.headers.get('Authorization') || '';
  const given = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!env.ADMIN_KEY || !given || !(await sameSecret(given, env.ADMIN_KEY))) {
    return json({ error: 'Not allowed.' }, 403);
  }

  const row = await env.DB
    .prepare('DELETE FROM notes WHERE id = ? RETURNING article')
    .bind(id)
    .first();
  if (!row) return json({ error: 'No such note.' }, 404);

  ctx.waitUntil(caches.default.delete(cacheKey(url, row.article)));
  return json({ deleted: id });
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

let manifest = null; // { at, slugs: Set } of commentary-enabled articles

/** True when articles.json marks this slug "commentary": true. */
async function commentaryEnabled(env, url, slug) {
  if (!slug) return false;
  if (!manifest || Date.now() - manifest.at > 60 * 1000) {
    const response = await env.ASSETS.fetch(new Request(new URL('/articles.json', url.origin)));
    const articles = response.ok ? await response.json() : [];
    manifest = {
      at: Date.now(),
      slugs: new Set(articles.filter(a => a && a.commentary === true).map(a => a.slug))
    };
  }
  return manifest.slugs.has(slug);
}

async function turnstileOk(env, token, ip) {
  if (!env.TURNSTILE_SECRET || !token) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form
  });
  if (!response.ok) return false;
  const result = await response.json();
  return result.success === true;
}

/** Keep text to `max` characters and drop control characters (newlines allowed when asked). */
function clean(value, max, allowNewlines) {
  let text = String(value ?? '').slice(0, max * 2);
  text = text.replace(/\r\n?/g, '\n');
  text = allowNewlines
    ? text.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').replace(/\n{3,}/g, '\n\n')
    : text.replace(/[\u0000-\u001F\u007F]/g, ' ');
  return text.slice(0, max);
}

function cacheKey(url, article) {
  return new Request(`${url.origin}/api/notes?article=${encodeURIComponent(article)}`);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** Constant-time comparison (hashing first makes both inputs the same length). */
async function sameSecret(a, b) {
  const [ha, hb] = await Promise.all(
    [a, b].map(s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  );
  return crypto.subtle.timingSafeEqual(ha, hb);
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers
    }
  });
}
