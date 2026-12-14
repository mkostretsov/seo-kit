# seo-kit

Универсальный SEO + GEO стандарт для ИИ-агентов (`rules/`) и автоматический Quality Gate (`bin/seo-gate.mjs` + `action.yml`) для статических/SSG-проектов.

## Подключение к проекту
1. Скопируйте `seo-gate.config.example.json` в корень проекта как `seo-gate.config.json`.
2. Добавьте шаг в `.github/workflows/deploy.yml` после `npm run build` и до деплоя:
```yaml
- name: SEO Quality Gate
  uses: mkostretsov/seo-kit@main
  with:
    dist-dir: dist
    config: seo-gate.config.json
    check-links: 'true'
npx github:mkostretsov/seo-kit --dir dist --site https://example.com
---

### Блок 2. Хелперы и CLI-обёртка (`lib/helpers.mjs` и `bin/seo-gate.mjs`)

```bash
cat << 'EOF' > lib/helpers.mjs
import fs from 'node:fs';
import path from 'node:path';

export function walkHtml(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(abs, acc);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) acc.push(abs);
  }
  return acc;
}

export function fileToRoute(distDir, absFile, trailingSlash) {
  const rel = path.relative(distDir, absFile).split(path.sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) {
    const base = '/' + rel.slice(0, -'/index.html'.length);
    return trailingSlash === 'never' ? base : `${base}/`;
  }
  return '/' + rel;
}

export function matchesPrefixOrExact(route, patterns) {
  const norm = route.toLowerCase();
  return (patterns || []).some((raw) => {
    const p = String(raw || '').toLowerCase();
    if (!p) return false;
    if (p.endsWith('/')) return norm === p || norm.startsWith(p) || `${norm}/` === p;
    return norm === p || norm.startsWith(`${p}/`);
  });
}

export function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

export function stripTags(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

export function getAttr(tag, attrName) {
  const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>]+))`, 'i');
  const m = tag.match(re);
  return m ? decodeEntities((m[1] ?? m[2] ?? m[3] ?? '').trim()) : null;
}

export function hasFileExtension(pathname) {
  return /\.[a-z0-9]{1,8}$/i.test(pathname.split('/').pop() || '');
}

export function checkTrailingSlashUrl(urlStr, policy, siteOrigin) {
  if (policy === 'ignore') return true;
  let u;
  try {
    u = new URL(urlStr, siteOrigin || 'https://example.com');
  } catch {
    return false;
  }
  if (u.pathname === '/' || hasFileExtension(u.pathname)) return true;
  if (policy === 'always') return u.pathname.endsWith('/');
  if (policy === 'never') return !u.pathname.endsWith('/');
  return true;
}

export function collectJsonLdUrls(node, siteOrigin, out = []) {
  if (!node) return out;
  if (typeof node === 'string') {
    if (siteOrigin && node.startsWith(siteOrigin) && !node.includes('{')) out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdUrls(item, siteOrigin, out);
    return out;
  }
  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'urlTemplate' || k === 'image' || k === 'logo' || k === 'contentUrl') continue;
      collectJsonLdUrls(v, siteOrigin, out);
    }
  }
  return out;
}

export function loadSitemapUrls(distDir, issues) {
  const urls = new Set();
  const filesRead = [];
  const extractLocs = (xml) => {
    const locs = [];
    const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
    let m;
    while ((m = re.exec(xml)) !== null) locs.push(decodeEntities(m[1].trim()));
    return locs;
  };

  for (const name of ['sitemap-index.xml', 'sitemap_index.xml']) {
    const p = path.join(distDir, name);
    if (!fs.existsSync(p)) continue;
    filesRead.push(name);
    for (const loc of extractLocs(fs.readFileSync(p, 'utf8'))) {
      let childPath = loc.replace(/^\/+/, '');
      try { childPath = new URL(loc).pathname.replace(/^\/+/, ''); } catch {}
      const localChild = path.join(distDir, childPath);
      if (fs.existsSync(localChild)) {
        filesRead.push(childPath);
        for (const u of extractLocs(fs.readFileSync(localChild, 'utf8'))) urls.add(u);
      } else {
        issues.push({ level: 'error', scope: name, code: 'SITEMAP_CHILD_MISSING', message: `Нет дочернего sitemap: ${childPath}` });
      }
    }
    return { found: true, filesRead, urls };
  }

  for (const name of ['sitemap.xml', 'sitemap-0.xml']) {
    const p = path.join(distDir, name);
    if (!fs.existsSync(p)) continue;
    filesRead.push(name);
    for (const u of extractLocs(fs.readFileSync(p, 'utf8'))) urls.add(u);
    return { found: true, filesRead, urls };
  }
  return { found: false, filesRead, urls };
}
