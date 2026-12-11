# yakimaedge.com

Static site, no server. The host (Cloudflare Workers, static assets + src/worker.js for /api/usbr) deploys this repo on every push to main. Only the public/ folder is served; README and tools/ are never published.

- public/index.html, style.css, app.js - the whole site
- River flows load live from USGS (waterservices.usgs.gov), forecast from NWS (api.weather.gov), in the visitor's browser
- public/gallery/ - fish photos + manifest.json (order shown). Photos are re-encoded by tools/add_photo.py, which strips ALL metadata (GPS, phone, dates) and gives them random names
- public/data/picks.json - updated after robinhood runs

House rules: nothing about us. No names, faces, captions, locations, or anything identifying. Fish only.
No analytics, no trackers, no third-party fonts or scripts.
