import fs from 'node:fs';
import path from 'node:path';
import {
  walkHtml, fileToRoute, matchesPrefixOrExact, decodeEntities, stripTags,
  getAttr, hasFileExtension, checkTrailingSlashUrl, collectJsonLdUrls,
  loadSitemapUrls, normalizeText, extractFaqQuestions,
} from './helpers.mjs';

const DEFAULT_CONFIG = {
  siteUrl: '',
  distDir: 'dist',
  trailingSlash: 'always',
  requireRobotsTxt: true,
  requireSitemap: true,
  titleMin: 20,
  titleMax: 70,
  descriptionMin: 50,
  descriptionMax: 170,
  minWords: 40,
  ignorePaths: ['/404.html', '/404/'],
  noindexPaths: [],
  ignoreLinkPrefixes: ['/api/', '/og/', '/uploads/', '/_astro/', '/_next/'],
  thinContentIgnorePaths: ['/embed/'],
};

export function runAudit(userOptions = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...userOptions };
  const distDir = path.resolve(cfg.distDir);
  const siteOrigin = cfg.siteUrl ? cfg.siteUrl.replace(/\/+$/, '') : '';
  const issues = [];
  const add = (level, scope, code, message) => issues.push({ level, scope, code, message });

  if (!fs.existsSync(distDir)) {
    add('error', 'site', 'DIST_NOT_FOUND', `Директория сборки не найдена: ${distDir}`);
    return { stats: { pagesChecked: 0, indexablePages: 0, sitemapUrls: 0, errors: 1, warnings: 0 }, issues };
  }

  // 1. robots.txt
  const robotsPath = path.join(distDir, 'robots.txt');
  if (cfg.requireRobotsTxt) {
    if (!fs.existsSync(robotsPath)) add('error', '/robots.txt', 'ROBOTS_MISSING', 'Отсутствует robots.txt');
    else {
      const txt = fs.readFileSync(robotsPath, 'utf8');
      if (/User-agent:\s*\*[\s\S]*?Disallow:\s*\/\s*($|\r?\n)/i.test(txt)) {
        add('error', '/robots.txt', 'ROBOTS_DISALLOW_ALL', 'Критично: robots.txt закрывает весь сайт (Disallow: /)');
      }
      if (!/^Sitemap:\s*https?:\/\//im.test(txt)) {
        add('warning', '/robots.txt', 'ROBOTS_NO_SITEMAP', 'В robots.txt не указана директива Sitemap:');
      }
    }
  }

  // 2. sitemap
  const sitemap = loadSitemapUrls(distDir, issues);
  const sitemapPathSet = new Set();
  if (cfg.requireSitemap && !sitemap.found) {
    add('error', 'sitemap', 'SITEMAP_MISSING', 'Не найден sitemap-index.xml или sitemap.xml');
  } else if (sitemap.found) {
    if (sitemap.urls.size === 0) add('error', 'sitemap', 'SITEMAP_EMPTY', 'В sitemap нет ни одного <loc>');
    for (const loc of sitemap.urls) {
      if (siteOrigin && !loc.startsWith(siteOrigin)) add('error', 'sitemap', 'SITEMAP_WRONG_ORIGIN', `Чужой домен в sitemap: ${loc}`);
      if (!checkTrailingSlashUrl(loc, cfg.trailingSlash, siteOrigin)) add('error', 'sitemap', 'SITEMAP_SLASH_MISMATCH', `Нарушен слэш в sitemap: ${loc}`);
      try { sitemapPathSet.add(new URL(loc).pathname); } catch {}
    }
  }

  // 3. HTML-страницы
  const seenTitles = new Map();
  const seenDescs = new Map();
  let pagesChecked = 0;
  let indexablePages = 0;

  for (const absFile of walkHtml(distDir).sort()) {
    const route = fileToRoute(distDir, absFile, cfg.trailingSlash);
    if (matchesPrefixOrExact(route, cfg.ignorePaths)) continue;
    pagesChecked++;
    const html = fs.readFileSync(absFile, 'utf8');

    const htmlTag = html.match(/<html\b[^>]*>/i)?.[0] || '';
    if (!getAttr(htmlTag, 'lang')) add('warning', route, 'HTML_LANG_MISSING', 'Отсутствует lang у <html>');

    let description = '', robotsMeta = '', twitterCard = '', hasViewport = false, hasCharset = false;
    const og = {};
    for (const m of html.match(/<meta\b[^>]*>/gi) || []) {
      if (getAttr(m, 'charset')) hasCharset = true;
      const name = (getAttr(m, 'name') || '').toLowerCase();
      const prop = (getAttr(m, 'property') || '').toLowerCase();
      const content = getAttr(m, 'content') ?? '';
      if (name === 'viewport') hasViewport = true;
      if (name === 'description') description = content;
      if (name === 'robots') robotsMeta = content;
      if (name === 'twitter:card') twitterCard = content;
      if (prop.startsWith('og:')) og[prop] = content;
    }
    if (!hasCharset) add('error', route, 'CHARSET_MISSING', 'Нет <meta charset="utf-8">');
    if (!hasViewport) add('error', route, 'VIEWPORT_MISSING', 'Нет <meta name="viewport">');

    const isNoindex = /\bnoindex\b/i.test(robotsMeta);
    if (matchesPrefixOrExact(route, cfg.noindexPaths) && !isNoindex) {
      add('error', route, 'EXPECTED_NOINDEX', 'Страница из noindexPaths не содержит meta robots="noindex"');
    }
    if (isNoindex && sitemapPathSet.has(route)) {
      add('error', route, 'NOINDEX_IN_SITEMAP', 'Страница с noindex попала в sitemap');
    }

    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';
    if (!title) add('error', route, 'TITLE_MISSING', 'Пустой или отсутствующий <title>');

    const canonicals = (html.match(/<link\b[^>]*>/gi) || [])
      .filter((t) => (getAttr(t, 'rel') || '').toLowerCase().split(/\s+/).includes('canonical'))
      .map((t) => getAttr(t, 'href') || '');
    if (canonicals.length > 1) add('error', route, 'MULTIPLE_CANONICAL', `Несколько canonical (${canonicals.length})`);
    if (isNoindex && canonicals.length > 0) {
      add('warning', route, 'NOINDEX_WITH_CANONICAL', 'Конфликт сигналов: одновременно указаны meta noindex и link rel="canonical"');
    }

    const bodyClean = (html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] || html)
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    const visibleTextNorm = normalizeText(stripTags(bodyClean));

    if (!isNoindex) {
      indexablePages++;
      if (sitemap.found && !sitemapPathSet.has(route)) {
        add('warning', route, 'PAGE_MISSING_FROM_SITEMAP', 'Индексируемая страница отсутствует в sitemap.xml');
      }

      if (title) {
        if (title.length < cfg.titleMin) add('warning', route, 'TITLE_TOO_SHORT', `Короткий title (${title.length} < ${cfg.titleMin})`);
        else if (title.length > cfg.titleMax) add('warning', route, 'TITLE_TOO_LONG', `Длинный title (${title.length} > ${cfg.titleMax})`);
        if (seenTitles.has(title)) add('error', route, 'TITLE_DUPLICATE', `Дубликат title со страницей ${seenTitles.get(title)}`);
        else seenTitles.set(title, route);
      }

      if (!description) add('error', route, 'DESCRIPTION_MISSING', 'Нет meta description');
      else {
        if (description.length < cfg.descriptionMin) add('warning', route, 'DESCRIPTION_TOO_SHORT', `Короткий description (${description.length})`);
        else if (description.length > cfg.descriptionMax) add('warning', route, 'DESCRIPTION_TOO_LONG', `Длинный description (${description.length})`);
        if (seenDescs.has(description)) add('error', route, 'DESCRIPTION_DUPLICATE', `Дубликат description со страницей ${seenDescs.get(description)}`);
        else seenDescs.set(description, route);
      }

      const canonical = canonicals[0] || '';
      if (!canonical) add('error', route, 'CANONICAL_MISSING', 'Нет <link rel="canonical">');
      else if (!/^https?:\/\//i.test(canonical)) add('error', route, 'CANONICAL_NOT_ABSOLUTE', `Относительный canonical: ${canonical}`);
      else {
        if (siteOrigin && !canonical.startsWith(siteOrigin)) add('error', route, 'CANONICAL_WRONG_ORIGIN', `Чужой домен в canonical: ${canonical}`);
        if (!checkTrailingSlashUrl(canonical, cfg.trailingSlash, siteOrigin)) add('error', route, 'CANONICAL_SLASH_MISMATCH', `Нарушен слэш в canonical: ${canonical}`);
      }

      for (const reqOg of ['og:title', 'og:description', 'og:image', 'og:url']) {
        if (!og[reqOg]) add('warning', route, 'OG_MISSING', `Отсутствует ${reqOg}`);
      }
      if (!twitterCard) add('warning', route, 'TWITTER_CARD_MISSING', 'Отсутствует <meta name="twitter:card">');

      // Заголовки H1–H6 и контроль перескоков
      const headings = [];
      const hRe = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
      let hm;
      while ((hm = hRe.exec(bodyClean)) !== null) {
        const text = stripTags(hm[2]);
        if (text) headings.push({ level: Number(hm[1]), text });
      }
      const h1s = headings.filter((h) => h.level === 1);
      if (h1s.length === 0) add('error', route, 'H1_MISSING', 'На странице нет <h1>');
      else if (h1s.length > 1) add('error', route, 'H1_MULTIPLE', `Найдено несколько <h1> (${h1s.length})`);

      let prevLevel = 0;
      for (const h of headings) {
        if (prevLevel > 0 && h.level - prevLevel > 1) {
          add('warning', route, 'HEADING_SKIP', `Перескок уровня заголовков: H${prevLevel} → H${h.level} ("${h.text.slice(0, 40)}")`);
          break;
        }
        prevLevel = h.level;
      }

      if (!matchesPrefixOrExact(route, cfg.thinContentIgnorePaths)) {
        const words = stripTags(bodyClean).split(/\s+/).filter((w) => w.length > 1).length;
        if (words < cfg.minWords) add('warning', route, 'THIN_CONTENT', `Мало текста (${words} слов < ${cfg.minWords})`);
      }

      const imgs = bodyClean.match(/<img\b[^>]*>/gi) || [];
      let missingAlt = 0, missingDims = 0;
      for (const img of imgs) {
        if (getAttr(img, 'alt') === null && getAttr(img, 'aria-hidden') !== 'true') missingAlt++;
        const src = (getAttr(img, 'src') || '').toLowerCase();
        const cls = getAttr(img, 'class') || '';
        const hasAttrs = getAttr(img, 'width') && getAttr(img, 'height');
        const hasCssSize = /\bw-/.test(cls) && /\bh-/.test(cls);
        if (!hasAttrs && !hasCssSize && !src.endsWith('.svg') && !src.startsWith('data:')) missingDims++;
      }
      if (missingAlt > 0) add('warning', route, 'IMG_ALT_MISSING', `Нет alt у ${missingAlt} изображений`);
      if (missingDims > 0) add('warning', route, 'IMG_DIMENSIONS_MISSING', `У ${missingDims} <img> не заданы width/height (риск CLS)`);
    }

    // JSON-LD + синхронизация FAQPage с видимым HTML (GEO/Spam policy)
    const ldRe = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let ldm, ldIdx = 0;
    while ((ldm = ldRe.exec(html)) !== null) {
      ldIdx++;
      try {
        const parsed = JSON.parse(ldm[1].trim());
        for (const obj of Array.isArray(parsed) ? parsed : [parsed]) {
          if (!obj['@context'] || !obj['@type']) add('error', route, 'JSONLD_INVALID_SCHEMA', `JSON-LD #${ldIdx} без @context/@type`);
          for (const su of collectJsonLdUrls(obj, siteOrigin)) {
            let p = '';
            try { p = new URL(su).pathname; } catch { continue; }
            if (matchesPrefixOrExact(p, cfg.ignoreLinkPrefixes)) continue;
            if (!checkTrailingSlashUrl(su, cfg.trailingSlash, siteOrigin)) add('error', route, 'JSONLD_SLASH_MISMATCH', `Нарушен слэш в JSON-LD: ${su}`);
          }
          for (const q of extractFaqQuestions(obj)) {
            const qNorm = normalizeText(q);
            if (qNorm.length >= 6 && !visibleTextNorm.includes(qNorm)) {
              add('warning', route, 'FAQ_SCHEMA_HIDDEN_TEXT', `Вопрос из FAQPage JSON-LD не найден в видимом тексте: "${q.slice(0, 50)}"`);
            }
          }
        }
      } catch (err) {
        add('error', route, 'JSONLD_SYNTAX_ERROR', `Сломанный JSON-LD #${ldIdx}: ${err.message}`);
      }
    }

    // Внутренние ссылки (trailingSlash)
    if (cfg.trailingSlash !== 'ignore') {
      const badLinks = new Set();
      const aRe = /<a\b[^>]*>/gi;
      let am;
      while ((am = aRe.exec(html)) !== null) {
        const href = getAttr(am[0], 'href');
        if (!href || !href.startsWith('/') || href.startsWith('//')) continue;
        const clean = href.split(/[?#]/)[0];
        if (!clean || clean === '/' || hasFileExtension(clean) || matchesPrefixOrExact(clean, cfg.ignoreLinkPrefixes)) continue;
        const ok = cfg.trailingSlash === 'always' ? clean.endsWith('/') : !clean.endsWith('/');
        if (!ok) badLinks.add(href);
      }
      if (badLinks.size > 0) {
        add('error', route, 'INTERNAL_LINK_SLASH_MISMATCH', `Ссылки (${badLinks.size}) нарушают trailingSlash="${cfg.trailingSlash}": ${Array.from(badLinks).slice(0, 4).join(', ')}`);
      }
    }
  }

  return {
    stats: {
      pagesChecked,
      indexablePages,
      sitemapUrls: sitemap.urls.size,
      errors: issues.filter((i) => i.level === 'error').length,
      warnings: issues.filter((i) => i.level === 'warning').length,
    },
    issues,
  };
}
