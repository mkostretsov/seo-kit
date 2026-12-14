# SEO + GEO Playbook — Карта стандарта

- `01-technical-seo.md` — краулинг, слэши, 301, canonical, robots, sitemap, заголовки.
- `02-onpage-and-head.md` — `<head>`, Title/Description, H1–H6, OpenGraph, CWV, a11y.
- `03-schema-and-geo.md` — JSON-LD (Schema.org) и GEO/AEO (AI Overviews, Яндекс Нейро, LLM).
- `04-pseo-and-runet.md` — антиспам pSEO, Яндекс Вебмастер, E-E-A-T и 152-ФЗ.

## Матрица критичности
- **P0 (Блокер):** закрытие сайта в `robots.txt`, 200 вместо 404, петли 301, сломанный JSON-LD, дубли `title`, `noindex` в `sitemap`, битые внутренние ссылки.
- **P1 (Высокий):** нет/конфликт `canonical`, разнобой слэшей, 0 или >1 `H1`, нет `description`/`viewport`, красные Core Web Vitals.
- **P2 (Рост/CTR):** слабые сниппеты, нет `og:image`, нет `FAQPage`/`BreadcrumbList`, мало текста на посадочной.
- **P3 (Полировка):** мелкие правки `H2–H6`, вторичные `alt`, расширение перелинковки.
