# SSL-сертифікати

Покладіть сюди два файли:

- `fullchain.pem` — сертифікат разом із ланцюжком;
- `privkey.pem` — приватний ключ.

Під час запуску контейнера `nginx` скрипт `nginx/entrypoint/select-site.sh` перевіряє їх наявність:
якщо обидва файли є — вмикається `nginx/sites/https.conf` (HTTPS + редірект HTTP → HTTPS),
інакше — `nginx/sites/http.conf` (лише HTTP). Після додавання сертифікатів виконайте
`docker compose restart nginx`.

Не додавайте ключі в git (вони вже в `.gitignore`).
