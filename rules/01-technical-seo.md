# 01. Техническое SEO, URL и индексация
- Единый формат URL (`trailingSlash: always` или `never`) везде: `<a href>`, `canonical`, `sitemap`, JSON-LD, шаринг.
- Никаких цепочек 301: сначала `http->https` и `www->non-www`, затем пользовательские 301, затем слэши.
- Несуществующие URL отдают честный HTTP **404**.
- В `robots.txt` всегда есть абсолютный `Sitemap: https://...`.
- Служебные разделы (`/admin/`, `/api/`, `/embed/*`, черновики) закрыты `noindex` и исключены из `sitemap`.
- Кэширование: статические ассеты — `max-age=31536000, immutable`, HTML — `max-age=0, must-revalidate`.
