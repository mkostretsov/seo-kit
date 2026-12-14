const DEFAULT_LIVE = {
  siteUrl: '',
  trailingSlash: 'always',
  checkUrls: ['/'],
  expectNoindexUrls: [],
  checkHttpsRedirect: true,
  checkWwwRedirect: true,
  checkSoft404: true,
  maxRedirects: 1,
  timeoutMs: 10000,
  userAgent: 'Mozilla/5.0 (compatible; seo-kit-live/2.0)',
};

async function fetchTrace(startUrl, { maxHops = 6, timeoutMs = 10000, userAgent }) {
  const hops = [];
  let current = startUrl;
  for (let i = 0; i <= maxHops; i++) {
    const res = await fetch(current, {
      redirect: 'manual',
      headers: { 'user-agent': userAgent },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const loc = res.headers.get('location');
    hops.push({
      url: current,
      status: res.status,
      location: loc,
      headers: Object.fromEntries(res.headers.entries()),
    });
    if (res.status >= 300 && res.status < 400 && loc) {
      current = new URL(loc, current).toString();
      continue;
    }
    const body = await res.text();
    return { hops, final: hops[hops.length - 1], body };
  }
  return { hops, final: hops[hops.length - 1], body: '', loop: true };
}

export async function runLiveAudit(userOptions = {}) {
  const cfg = { ...DEFAULT_LIVE, ...userOptions };
  const issues = [];
  const add = (level, scope, code, message) => issues.push({ level, scope, code, message });

  if (!cfg.siteUrl) {
    add('error', 'live', 'LIVE_SITE_URL_REQUIRED', 'Не указан siteUrl для проверки живого сайта');
    return { stats: { urlsChecked: 0, errors: 1, warnings: 0 }, issues };
  }

  const origin = cfg.siteUrl.replace(/\/+$/, '');
  const parsed = new URL(origin);
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  let urlsChecked = 0;

  // 1. Проверка целевых страниц (200 OK, цепочки редиректов, базовые заголовки)
  for (const rawPath of cfg.checkUrls) {
    const p = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const target = `${origin}${p}`;
    urlsChecked++;
    try {
      const tr = await fetchTrace(target, cfg);
      const redirects = tr.hops.length - 1;
      if (tr.loop) {
        add('error', p, 'REDIRECT_LOOP', `Зацикленный редирект на ${target}`);
        continue;
      }
      if (redirects > cfg.maxRedirects) {
        add('error', p, 'REDIRECT_CHAIN', `Цепочка редиректов (${redirects} хопов): ${tr.hops.map((h) => `${h.status} ${h.url}`).join(' → ')}`);
      }
      if (tr.final.status !== 200) {
        add('error', p, 'HTTP_STATUS_ERROR', `Ожидался 200 OK, получен ${tr.final.status}`);
      } else {
        const nosniff = (tr.final.headers['x-content-type-options'] || '').toLowerCase();
        if (nosniff !== 'nosniff') {
          add('warning', p, 'MISSING_NOSNIFF', 'Нет заголовка X-Content-Type-Options: nosniff');
        }
        const xRobots = (tr.final.headers['x-robots-tag'] || '').toLowerCase();
        if (xRobots.includes('noindex')) {
          add('error', p, 'UNEXPECTED_X_ROBOTS_NOINDEX', `Индексируемая страница отдаёт X-Robots-Tag: ${xRobots}`);
        }
      }
    } catch (err) {
      add('error', p, 'HTTP_FETCH_FAILED', `Ошибка запроса ${target}: ${err.message}`);
    }
  }

  // 2. HTTP -> HTTPS (ровно 1 редирект 301/308)
  if (cfg.checkHttpsRedirect && parsed.protocol === 'https:' && !isLocal) {
    urlsChecked++;
    try {
      const tr = await fetchTrace(`http://${parsed.host}/`, cfg);
      const redirects = tr.hops.length - 1;
      if (redirects === 0 || !tr.final.url.startsWith('https://')) {
        add('error', 'http://', 'HTTP_NO_HTTPS_REDIRECT', 'HTTP-версия не перенаправляет на HTTPS');
      } else if (redirects > cfg.maxRedirects) {
        add('error', 'http://', 'HTTP_REDIRECT_CHAIN', `Цепочка редиректов с HTTP (${redirects} хопов)`);
      }
    } catch (err) {
      add('warning', 'http://', 'HTTP_CHECK_FAILED', `Не удалось проверить http:// редирект: ${err.message}`);
    }
  }

  // 3. www -> non-www (если основной домен без www)
  if (cfg.checkWwwRedirect && !parsed.hostname.startsWith('www.') && !isLocal) {
    urlsChecked++;
    try {
      const tr = await fetchTrace(`${parsed.protocol}//www.${parsed.host}/`, cfg);
      const redirects = tr.hops.length - 1;
      if (redirects === 0 || !tr.final.url.startsWith(origin)) {
        add('warning', 'www', 'WWW_NO_REDIRECT', `www.${parsed.host} не редиректит на ${origin}`);
      } else if (redirects > cfg.maxRedirects) {
        add('error', 'www', 'WWW_REDIRECT_CHAIN', `Цепочка редиректов с www (${redirects} хопов)`);
      }
    } catch (err) {
      add('warning', 'www', 'WWW_CHECK_FAILED', `Не удалось проверить www-редирект: ${err.message}`);
    }
  }

  // 4. Честный 404 (защита от Soft-404)
  if (cfg.checkSoft404) {
    urlsChecked++;
    try {
      const tr = await fetchTrace(`${origin}/__seo-gate-404-probe__/`, cfg);
      if (tr.final.status !== 404) {
        add('error', '/404', 'SOFT_404', `Несуществующий URL вернул HTTP ${tr.final.status} вместо 404`);
      }
    } catch (err) {
      add('error', '/404', 'HTTP_FETCH_FAILED', `Ошибка проверки 404: ${err.message}`);
    }
  }

  // 5. Живой robots.txt и доступность Sitemap
  urlsChecked++;
  try {
    const tr = await fetchTrace(`${origin}/robots.txt`, cfg);
    if (tr.final.status !== 200) {
      add('error', '/robots.txt', 'LIVE_ROBOTS_MISSING', `robots.txt вернул HTTP ${tr.final.status}`);
    } else {
      if (/User-agent:\s*\*[\s\S]*?Disallow:\s*\/\s*($|\r?\n)/i.test(tr.body)) {
        add('error', '/robots.txt', 'LIVE_ROBOTS_DISALLOW_ALL', 'Живой robots.txt закрывает весь сайт (Disallow: /)');
      }
      const sm = tr.body.match(/^Sitemap:\s*(https?:\/\/\S+)/im);
      if (!sm) {
        add('warning', '/robots.txt', 'LIVE_ROBOTS_NO_SITEMAP', 'В живом robots.txt нет строки Sitemap:');
      } else {
        urlsChecked++;
        const smTr = await fetchTrace(sm[1].trim(), cfg);
        if (smTr.final.status !== 200) {
          add('error', sm[1].trim(), 'LIVE_SITEMAP_ERROR', `Sitemap из robots.txt вернул HTTP ${smTr.final.status}`);
        }
      }
    }
  } catch (err) {
    add('error', '/robots.txt', 'HTTP_FETCH_FAILED', `Ошибка проверки robots.txt: ${err.message}`);
  }

  // 6. Закрытые от индексации маршруты (/embed/*, /admin/*)
  for (const rawPath of cfg.expectNoindexUrls || []) {
    const p = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    urlsChecked++;
    try {
      const tr = await fetchTrace(`${origin}${p}`, cfg);
      const status = tr.final.status;
      const xRobots = (tr.final.headers['x-robots-tag'] || '').toLowerCase();
      const hasMetaNoindex = /<meta[^>]+name=["']robots["'][^>]+noindex/i.test(tr.body);
      const blocked = status === 401 || status === 403 || status === 404 || xRobots.includes('noindex') || hasMetaNoindex;
      if (!blocked) {
        add('error', p, 'LIVE_EXPECTED_NOINDEX', `Путь ${p} открыт (HTTP ${status}) без X-Robots-Tag и без meta noindex`);
      }
    } catch (err) {
      add('warning', p, 'HTTP_FETCH_FAILED', `Не удалось проверить закрытый путь ${p}: ${err.message}`);
    }
  }

  return {
    stats: {
      urlsChecked,
      errors: issues.filter((i) => i.level === 'error').length,
      warnings: issues.filter((i) => i.level === 'warning').length,
    },
    issues,
  };
}
