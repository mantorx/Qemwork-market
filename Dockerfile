# Préproduction : les migrations et le compte propriétaire restent hors de l’image web.
FROM postgres:19-bookworm AS database
COPY backend/db/ /opt/qemwork/
COPY deploy/init.sql /docker-entrypoint-initdb.d/01-qemwork.sql

FROM node:24-bookworm-slim AS web
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY backend/src/ ./src/
COPY frontend/ /app/frontend/
COPY deploy/start.mjs deploy/keys.mjs /app/deploy/
ENV NODE_ENV=production
USER node
CMD ["node","/app/deploy/start.mjs"]
