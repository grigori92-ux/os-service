# ОСЬ — автосервис: образ для деплоя на VPS или любой хостинг с Docker
FROM node:24-alpine

WORKDIR /app

COPY server.mjs schema.sql ./
COPY public ./public

RUN mkdir -p /app/data && addgroup -S app && adduser -S app -G app \
    && chown -R app:app /app
USER app

ENV NODE_ENV=production
EXPOSE 8080

CMD ["node", "server.mjs"]
