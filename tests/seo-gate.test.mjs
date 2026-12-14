import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAudit } from '../bin/seo-gate.mjs';

const makeTmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'seo-gate-'));
const writeFile = (root, rel, content) => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
};
const TEXT = 'Подробное описание работы инструмента, алгоритмов и сценариев использования. '.repeat(6);

test('эталонная сборка проходит v2 с 0 ошибок и 0 предупреждений', () => {
  const dir = makeTmp();
  try {
    writeFile(dir, 'robots.txt', 'User-agent: *\nAllow: /\nSitemap: https://example.ru/sitemap-index.xml\n');
    writeFile(dir, 'sitemap-index.xml', '<sitemapindex><sitemap><loc>https://example.ru/sitemap-0.xml</loc></sitemap></sitemapindex>');
    writeFile(dir, 'sitemap-0.xml', '<urlset><url><loc>https://example.ru/</loc></url><url><loc>https://example.ru/about/</loc></url></urlset>');
    writeFile(
      dir,
      'index.html',
      '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Главная страница сервиса примеров — Example</title>' +
      '<meta name="description" content="Бесплатные онлайн-инструменты с быстрой работой и мгновенной проверкой результата.">' +
      '<link rel="canonical" href="https://example.ru/">' +
      '<meta property="og:title" content="Главная"><meta property="og:description" content="Описание">' +
      '<meta property="og:image" content="https://example.ru/og.png"><meta property="og:url" content="https://example.ru/">' +
      '<meta name="twitter:card" content="summary_large_image">' +
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Как работает сервис?","acceptedAnswer":{"@type":"Answer","text":"Локально."}}]}</script>' +
      '</head><body><h1>Главная</h1><h2>Как работает сервис?</h2><p>' + TEXT + '</p><a href="/about/">О нас</a><img src="/a.webp" alt="Фото" width="200" height="100"></body></html>'
    );
    writeFile(
      dir,
      'about/index.html',
      '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>О проекте и принципах работы — Example</title>' +
      '<meta name="description" content="Узнайте, как устроен сервис Example и какие алгоритмы используются на практике.">' +
      '<link rel="canonical" href="https://example.ru/about/">' +
      '<meta property="og:title" content="О нас"><meta property="og:description" content="Описание">' +
      '<meta property="og:image" content="https://example.ru/og.png"><meta property="og:url" content="https://example.ru/about/">' +
      '<meta name="twitter:card" content="summary"></head><body><h1>О проекте</h1><p>' + TEXT + '</p><a href="/">На главную</a></body></html>'
    );
    writeFile(
      dir,
      'embed/w/index.html',
      '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Виджет</title></head><body>Widget</body></html>'
    );

    const res = runAudit({ distDir: dir, siteUrl: 'https://example.ru', trailingSlash: 'always', noindexPaths: ['/embed/'] });
    assert.equal(res.stats.errors, 0, JSON.stringify(res.issues, null, 2));
    assert.equal(res.stats.warnings, 0, JSON.stringify(res.issues, null, 2));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('линтер v2 ловит SEO-баги и новые GEO/a11y предупреждения', () => {
  const dir = makeTmp();
  try {
    writeFile(dir, 'robots.txt', 'User-agent: *\nDisallow: /\n');
    writeFile(dir, 'sitemap.xml', '<urlset><url><loc>https://example.ru/a</loc></url><url><loc>https://example.ru/embed/w/</loc></url></urlset>');
    writeFile(
      dir,
      'a/index.html',
      '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
      '<title>Дубликат заголовка страницы</title>' +
      '<meta name="description" content="Одинаковое описание достаточной длины для проверки детектора дублей.">' +
      '<link rel="canonical" href="https://example.ru/a"><script type="application/ld+json">{ bad</script>' +
      '</head><body><a href="/b">Без слэша</a><img src="/pic.webp" alt="x"></body></html>'
    );
    writeFile(
      dir,
      'b/index.html',
      '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
      '<title>Дубликат заголовка страницы</title>' +
      '<meta name="description" content="Одинаковое описание достаточной длины для проверки детектора дублей.">' +
      '<link rel="canonical" href="https://example.ru/b/">' +
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Скрытый вопрос которого нет в HTML?"}]}</script>' +
      '</head><body><h1>Раз</h1><h4>Перескок</h4><h1>Два</h1></body></html>'
    );
    writeFile(
      dir,
      'embed/w/index.html',
      '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><link rel="canonical" href="https://example.ru/a/"><title>W</title></head><body></body></html>'
    );

    const res = runAudit({ distDir: dir, siteUrl: 'https://example.ru', trailingSlash: 'always', noindexPaths: ['/embed/'] });
    const codes = new Set(res.issues.map((i) => i.code));
    for (const c of [
      'ROBOTS_DISALLOW_ALL', 'SITEMAP_SLASH_MISMATCH', 'NOINDEX_IN_SITEMAP',
      'TITLE_DUPLICATE', 'DESCRIPTION_DUPLICATE', 'CANONICAL_SLASH_MISMATCH',
      'JSONLD_SYNTAX_ERROR', 'INTERNAL_LINK_SLASH_MISMATCH', 'H1_MISSING', 'H1_MULTIPLE',
      'NOINDEX_WITH_CANONICAL', 'HEADING_SKIP', 'FAQ_SCHEMA_HIDDEN_TEXT',
      'PAGE_MISSING_FROM_SITEMAP', 'IMG_DIMENSIONS_MISSING'
    ]) {
      assert.ok(codes.has(c), 'Не пойман код ' + c);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
