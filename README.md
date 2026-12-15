# seo-kit v2

Универсальный SEO + GEO стандарт для ИИ-агентов (`rules/`, `prompts/`) и автоматический Quality Gate (`seo-gate`, `seo-gate-live`, `lychee`, опциональный Lighthouse CI).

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

## 2. Локальный запуск (статика и живой сайт)
```bash
npx --yes -p github:mkostretsov/seo-kit seo-gate --dir dist --config seo-gate.config.json
npx --yes -p github:mkostretsov/seo-kit seo-gate-live --site https://example.com
```

## 3. Правила и промпты для ИИ-агентов
- `rules/` — технические стандарты SEO/GEO для кода и вёрстки (подключаются в `GEMINI.md`).
- `prompts/` — 5 готовых сценариев анализа (аудит от фактов, быстрые победы GSC, кластеризация Вордстата, разбор конкурентов, GEO-видимость), адаптированных из `every-app/open-seo` (MIT).
- `templates/seo-context.example.md` — шаблон контекста проекта.
