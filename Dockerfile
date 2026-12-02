# ОСЬ — автосервис: образ для деплоя на любой хостинг с Docker
FROM node:24-alpine

WORKDIR /app

# только то, что нужно серверу
COPY server.mjs index.html admin.html privacy.html styles.css app.js ./
COPY fonts ./fonts
COPY img ./img

# база и её каталог (на хостинге с эфемерным диском данные живут до рестарта)
RUN mkdir -p /app/data && addgroup -S app && adduser -S app -G app \
    && chown -R app:app /app
USER app

ENV NODE_ENV=production
EXPOSE 8080

CMD ["node", "server.mjs"]
