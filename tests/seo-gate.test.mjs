import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAudit } from '../bin/seo-gate.mjs';

const makeTmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'seo-gate-'));
const write = (root, rel, content) => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
};
const TEXT = 'Подробное описание работы инструмента, алгоритмов и сценариев использования. '.repeat(6);

test('эталонная сборка проходит с 0 ошибок и 0 предупреждений', () => {
  const dir = makeTmp();
  try {
    write(dir, 'robots.txt', 'User-agent: *\nAllow: /\nSitemap: https://example.ru/sitemap-index.xml\n');
    write(dir, 'sitemap-index.xml', '<sitemapindex><sitemap><loc>https://example.ru/sitemap-0.xml</loc></sitemap></sitemapindex>');
    write(dir, 'sitemap-0.xml', '<urlset><url><loc>https://example.ru/</loc></url><url><loc>https://example.ru/about/</loc></url></urlset>');
    write(dir, 'index.html', `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Главная страница сервиса примеров — Example</title><meta name="description" content="Бесплатные онлайн-инструменты с быстрой работой и мгновенной проверкой результата."><link rel="canonical" href="https://example.ru/"><meta property="og:title" content="Главная"><meta property="og:description" content="Описание"><meta property="og:image" content="https://example.ru/og.png"><script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","url":"https://example.ru/"}</script></head><body><h1>Главная</h1><p>${TEXT}</p><a href="/about/">О нас</a><img src="/a.webp" alt="Фото"></body></html>`);
    write(dir, 'about/index.html', `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>О проекте и принципах работы — Example</title><meta name="description" content="Узнайте, как устроен сервис Example и какие алгоритмы используются на практике."><link rel="canonical" href="https://example.ru/about/"><meta property="og:title" content="О нас"><meta property="og:description" content="Описание"><meta property="og:image" content="https://example.ru/og.png"></head><body><h1>О проекте</h1><p>${TEXT}</p><a href="/">На главную</a></body></html>`);
    write(dir, 'embed/w/index.html', `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Виджет</title></head><body>Widget</body></html>`);

    const res = runAudit({ distDir: dir, siteUrl: 'https://example.ru', trailingSlash: 'always', noindexPaths: ['/embed/'] });
    assert.equal(res.stats.errors, 0, JSON.stringify(res.issues, null, 2));
    assert.equal(res.stats.warnings, 0, JSON.stringify(res.issues, null, 2));
    assert.equal(res.stats.pagesChecked, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('линтер ловит критические SEO-баги', () => {
  const dir = makeTmp();
  try {
    write(dir, 'robots.txt', 'User-agent: *\nDisallow: /\n');
    write(dir, 'sitemap.xml', '<urlset><url><loc>https://example.ru/a</loc></url><url><loc>https://example.ru/embed/w/</loc></url></urlset>');
    write(dir, 'a/index.html', `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Дубликат заголовка страницы</title><meta name="description" content="Одинаковое описание достаточной длины для проверки детектора дублей."><link rel="canonical" href="https://example.ru/a"><script type="application/ld+json">{ bad</script></head><body><a href="/b">Без слэша</a></body></html>`);
    write(dir, 'b/index.html', `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Дубликат заголовка страницы</title><meta name="description" content="Одинаковое описание достаточной длины для проверки детектора дублей."><link rel="canonical" href="https://example.ru/b/"></head><body><h1>Раз</h1><h1>Два</h1></body></html>`);
    write(dir, 'embed/w/index.html', `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>W</title></head><body></body></html>`);

    const res = runAudit({ distDir: dir, siteUrl: 'https://example.ru', trailingSlash: 'always', noindexPaths: ['/embed/'] });
    const codes = new Set(res.issues.map((i) => i.code));
    for (const c of ['ROBOTS_DISALLOW_ALL', 'SITEMAP_SLASH_MISMATCH', 'NOINDEX_IN_SITEMAP', 'TITLE_DUPLICATE', 'DESCRIPTION_DUPLICATE', 'CANONICAL_SLASH_MISMATCH', 'JSONLD_SYNTAX_ERROR', 'INTERNAL_LINK_SLASH_MISMATCH', 'H1_MISSING', 'H1_MULTIPLE']) {
      assert.ok(codes.has(c), `Не пойман код ${c}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
