// yakimaedge-site Worker: serves static assets from ./public, plus one
// same-origin proxy for Reclamation Hydromet (usbr.gov sends no CORS headers).
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/usbr') {
      const st = url.searchParams.get('station') || '';
      if (!/^[A-Z]{3,5}$/.test(st)) return new Response('bad station', { status: 400 });
      const pc = url.searchParams.get('pcode') || 'Q';
      if (pc !== 'Q' && pc !== 'AF' && pc !== 'WI' && pc !== 'WF') return new Response('bad pcode', { status: 400 });
      // WI = daily mean water temp (degF); only published in the daily archive, not instant
      const target = pc === 'WI'
        ? 'https://www.usbr.gov/pn-bin/daily.pl?station=' + st + '&pcode=WI&back=5&format=csv'
        : 'https://www.usbr.gov/pn-bin/instant.pl?station=' + st + '&pcode=' + pc + '&back=24&format=csv';
      try {
        const r = await fetch(target, { cf: { cacheTtl: 600, cacheEverything: true } });
        return new Response(await r.text(), {
          status: r.ok ? 200 : 502,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=600' }
        });
      } catch (e) {
        return new Response('upstream error', { status: 502 });
      }
    }
    return env.ASSETS.fetch(request);
  }
};
