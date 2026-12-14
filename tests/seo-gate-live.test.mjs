import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { runLiveAudit } from '../lib/live.mjs';

const startServer = (handler) => new Promise((resolve) => {
  const srv = http.createServer(handler);
  srv.listen(0, '127.0.0.1', () => resolve({ srv, url: 'http://127.0.0.1:' + srv.address().port }));
});

test('seo-gate-live проходит чистый сервер с 0 ошибок', async () => {
  const { srv, url } = await startServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.url === '/') { res.writeHead(200); return res.end('<h1>OK</h1>'); }
    if (req.url === '/robots.txt') { res.writeHead(200); return res.end('User-agent: *\nAllow: /\nSitemap: ' + url + '/sitemap.xml\n'); }
    if (req.url === '/sitemap.xml') { res.writeHead(200); return res.end('<urlset></urlset>'); }
    if (req.url === '/admin/') { res.writeHead(403); return res.end('Forbidden'); }
    if (req.url === '/embed/x/') { res.setHeader('X-Robots-Tag', 'noindex, nofollow'); res.writeHead(200); return res.end('Embed'); }
    res.writeHead(404); res.end('Not found');
  });
  try {
    const r = await runLiveAudit({ siteUrl: url, checkUrls: ['/'], expectNoindexUrls: ['/admin/', '/embed/x/'] });
    assert.equal(r.stats.errors, 0, JSON.stringify(r.issues, null, 2));
    assert.equal(r.stats.warnings, 0, JSON.stringify(r.issues, null, 2));
  } finally {
    srv.close();
  }
});

test('seo-gate-live ловит цепочку 301, Soft-404 и открытый noindex', async () => {
  const { srv, url } = await startServer((req, res) => {
    if (req.url === '/hop1') { res.writeHead(301, { Location: '/hop2' }); return res.end(); }
    if (req.url === '/hop2') { res.writeHead(301, { Location: '/final' }); return res.end(); }
    if (req.url === '/final') { res.writeHead(200); return res.end('OK'); }
    if (req.url === '/robots.txt') { res.writeHead(200); return res.end('User-agent: *\nDisallow: /\n'); }
    if (req.url === '/admin/') { res.writeHead(200); return res.end('Open!'); }
    res.writeHead(200); res.end('Soft 404');
  });
  try {
    const r = await runLiveAudit({ siteUrl: url, checkUrls: ['/hop1'], expectNoindexUrls: ['/admin/'] });
    const codes = new Set(r.issues.map((i) => i.code));
    for (const c of ['REDIRECT_CHAIN', 'SOFT_404', 'LIVE_ROBOTS_DISALLOW_ALL', 'LIVE_EXPECTED_NOINDEX']) {
      assert.ok(codes.has(c), 'Не пойман код ' + c);
    }
  } finally {
    srv.close();
  }
});
