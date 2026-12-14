#!/usr/bin/env node
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runLiveAudit } from '../lib/live.mjs';
export { runLiveAudit };

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--site' && argv[i + 1]) opts.siteUrl = argv[++i];
    else if (a === '--config' && argv[i + 1]) opts.configPath = argv[++i];
    else if (a === '--strict') opts.strict = true;
    else if (a === '--json') opts.json = true;
    else if (!a.startsWith('-') && !opts.siteUrl) opts.siteUrl = a;
  }
  return opts;
}

function formatSummary(result, siteUrl) {
  const { stats, issues } = result;
  const status = stats.errors === 0 ? 'PASSED' : 'FAILED';
  const lines = [
    '## SEO Gate Live Audit (' + siteUrl + ') — ' + status,
    '',
    '| Метрика | Значение |',
    '| --- | ---: |',
    '| Проверено URL | ' + stats.urlsChecked + ' |',
    '| Ошибок | **' + stats.errors + '** |',
    '| Предупреждений | ' + stats.warnings + ' |',
    '',
  ];
  if (issues.length > 0) {
    lines.push('| Уровень | Путь | Код | Описание |', '| --- | --- | --- | --- |');
    for (const i of issues.slice(0, 50)) {
      lines.push('| ' + i.level.toUpperCase() + ' | `' + i.scope + '` | `' + i.code + '` | ' + i.message.replace(/\|/g, '\\|') + ' |');
    }
  }
  return lines.join('\n') + '\n';
}

async function main() {
  const cli = parseArgs(process.argv.slice(2));
  const cfgPath = cli.configPath || (fs.existsSync('seo-gate.config.json') ? 'seo-gate.config.json' : null);
  const fileCfg = cfgPath && fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
  const liveCfg = {
    siteUrl: cli.siteUrl || fileCfg.siteUrl || '',
    trailingSlash: fileCfg.trailingSlash || 'always',
    ...(fileCfg.live || {}),
  };

  const result = await runLiveAudit(liveCfg);

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatSummary(result, liveCfg.siteUrl), 'utf8');
  }
  if (cli.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('\n[seo-gate-live] Сайт: ' + liveCfg.siteUrl + ' | Проверено URL: ' + result.stats.urlsChecked);
    for (const i of result.issues) {
      console.log('  [' + (i.level === 'error' ? 'ERROR' : 'WARN ') + '] ' + i.scope + ' (' + i.code + '): ' + i.message);
    }
    console.log('[seo-gate-live] Итог: ошибок=' + result.stats.errors + ', предупреждений=' + result.stats.warnings + '\n');
  }
  if (result.stats.errors > 0 || (cli.strict && result.stats.warnings > 0)) process.exit(1);
}

let isMain = false;
try {
  isMain = Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
} catch {}
if (isMain) main();
