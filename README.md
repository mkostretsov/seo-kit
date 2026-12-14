# seo-kit v2

Универсальный SEO + GEO стандарт для ИИ-агентов (`rules/`) и автоматический Quality Gate (`seo-gate`, `seo-gate-live`, `lychee`, опциональный Lighthouse CI).

## 1. Проверка статики в GitHub Actions
```yaml
- name: SEO Quality Gate
  uses: mkostretsov/seo-kit@main
  with:
    dist-dir: dist
    config: seo-gate.config.json
    check-links: 'true'
    run-lighthouse: 'false'
```

## 2. Локальный запуск и мониторинг живого сайта
```bash
npx github:mkostretsov/seo-kit --dir dist --config seo-gate.config.json
npx -p github:mkostretsov/seo-kit seo-gate-live --site https://example.com
```
