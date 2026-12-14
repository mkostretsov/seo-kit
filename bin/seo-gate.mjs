#!/usr/bin/env node
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runAudit } from '../lib/audit.mjs';
export { runAudit };

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir' && argv[i + 1]) opts.distDir = argv[++i];
    else if (a === '--config' && argv[i + 1]) opts.configPath = argv[++i];
    else if (a === '--site' && argv[i + 1]) opts.siteUrl = argv[++i];
    else if (a === '--slash' && argv[i + 1]) opts.trailingSlash = argv[++i];
    else if (a === '--strict') opts.strict = true;
    else if (a === '--json') opts.json = true;
    else if (!a.startsWith('-') && !opts.distDir) opts.distDir = a;
  }
  return opts;
}

function formatSummaryMarkdown({ stats, issues }) {
  const status = stats.errors === 0 ? '✅ PASSED' : '❌ FAILED';
  const lines = [
    `## SEO Gate Audit — ${status}`, '',
    '| Метрика | Значение |', '| --- | ---: |',
    `| Проверено страниц | ${stats.pagesChecked} |`,
    `| Индексируемых | ${stats.indexablePages} |`,
    `| URL в sitemap | ${stats.sitemapUrls} |`,
    `| Ошибок (P0/P1) | **${stats.errors}** |`,
    `| Предупреждений (P2) | ${stats.warnings} |`, ''
  ];
  if (issues.length > 0) {
    lines.push('| Уровень | Страница | Код | Описание |', '| --- | --- | --- | --- |');
    for (const i of issues.slice(0, 50)) {
      lines.push(`| ${i.level === 'error' ? '🔴 ERROR' : '🟡 WARN'} | \`${i.scope}\` | \`${i.code}\` | ${i.message.replace(/\|/g, '\\|')} |`);
    }
  }
  return lines.join('\n') + '\n';
}

function main() {
  const cli = parseArgs(process.argv.slice(2));
  const cfgPath = cli.configPath || (fs.existsSync('seo-gate.config.json') ? 'seo-gate.config.json' : null);
  const fileCfg = cfgPath && fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
  const result = runAudit({
    ...fileCfg,
    ...(cli.distDir ? { distDir: cli.distDir } : {}),
    ...(cli.siteUrl ? { siteUrl: cli.siteUrl } : {}),
    ...(cli.trailingSlash ? { trailingSlash: cli.trailingSlash } : {}),
  });

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatSummaryMarkdown(result), 'utf8');
  }
  if (cli.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const { stats, issues } = result;
    console.log(`\n[seo-gate] Страниц: ${stats.pagesChecked} (индексируемых: ${stats.indexablePages}, sitemap: ${stats.sitemapUrls})`);
    for (const i of issues) console.log(`  [${i.level === 'error' ? 'ERROR' : 'WARN '}] ${i.scope} (${i.code}): ${i.message}`);
    console.log(`[seo-gate] Итог: ошибок=${stats.errors}, предупреждений=${stats.warnings}\n`);
  }
  if (result.stats.errors > 0 || (cli.strict && result.stats.warnings > 0)) process.exit(1);
}

let isMain = false;
try {
  isMain = Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
} catch {}
if (isMain) main();
