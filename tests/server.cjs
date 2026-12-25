// Serves docs/ under /pay-ledger/, the way GitHub Pages does.
const http = require('http');
const { readFile } = require('fs/promises');
const { join, normalize, extname } = require('path');
const root = join(__dirname, '../docs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };
exports.serve = (port = 0, overrides = {}) => new Promise((ok) => {
  const s = http.createServer(async (q, r) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (!p.startsWith('/pay-ledger/')) { r.writeHead(404).end(); return; }
    p = p.slice('/pay-ledger'.length);
    if (p.endsWith('/')) p += 'index.html';
    try {
      const body = overrides[p] ?? await readFile(join(root, normalize(p)));
      r.writeHead(200, { 'content-type': types[extname(p)] ?? 'text/plain' }).end(body);
    } catch { r.writeHead(404).end(); }
  }).listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}/pay-ledger/`, close: () => { s.closeAllConnections(); s.close(); } }));
});
if (require.main === module) exports.serve(8080).then((s) => console.log(s.url));
