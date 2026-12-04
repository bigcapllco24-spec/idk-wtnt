// GET /?s=<song id>: the same page, but with the song's title and cover in the link preview
// (what WhatsApp, iMessage, X etc. show when the link is pasted). Everything else passes straight through.
import { ensureSchema } from './_lib.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));

export async function onRequestGet({ request, env, next }) {
  const url = new URL(request.url), id = url.searchParams.get('s');
  const page = await next();
  if (!id || !/^[0-9a-f-]{36}$/i.test(id) || !env.DB) return page;
  let row = null;
  try { await ensureSchema(env); row = await env.DB.prepare("SELECT title, artist, cover_key FROM items WHERE id = ? AND type = 'track' AND published = 1").bind(id).first(); } catch {}
  if (!row) return page;
  const title = `${row.title} · ${row.artist || 'idk∗wtnt'}`;
  const img = url.origin + (row.cover_key ? `/media/${row.cover_key}` : '/img/pour.jpg');
  const desc = 'Listen on idk∗wtnt: music, art, tees and other things from my desk.';
  const tags = [['og:type', 'music.song'], ['og:title', title], ['og:description', desc], ['og:image', img], ['og:url', url.href], ['og:site_name', 'idk∗wtnt']]
    .map(([p, c]) => `<meta property="${p}" content="${esc(c)}">`).join('')
    + `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:image" content="${esc(img)}">`;
  const out = new HTMLRewriter()
    .on('title', { element(e){ e.setInnerContent(title); } })
    .on('meta[name="description"]', { element(e){ e.setAttribute('content', desc); } })
    .on('head', { element(e){ e.append(tags, { html: true }); } })
    .transform(page);
  const h = new Headers(out.headers); h.set('Cache-Control', 'no-store');
  return new Response(out.body, { status: out.status, headers: h });
}
