// Cloudflare Pages Function: same-origin proxy for Reclamation Hydromet.
// usbr.gov sends no CORS headers, so the browser can't fetch it directly.
// Locked to flow (pcode=Q) for whitelisted-format station codes, so it is not an open proxy.
export async function onRequestGet({ request }) {
  const st = new URL(request.url).searchParams.get('station') || '';
  if (!/^[A-Z]{3,5}$/.test(st)) return new Response('bad station', { status: 400 });
  const target = 'https://www.usbr.gov/pn-bin/instant.pl?station=' + st + '&pcode=Q&back=24&format=csv';
  const r = await fetch(target, { cf: { cacheTtl: 600, cacheEverything: true } });
  return new Response(await r.text(), {
    status: r.ok ? 200 : 502,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=600' }
  });
}
