# Builds the pages and the server, then keeps only what is needed to run them.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build:server

FROM node:22-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
  && npm cache clean --force \
  && mkdir /data && chown node:node /data
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server/server.mjs ./dist-server/server.mjs
COPY scripts ./scripts
COPY drizzle ./drizzle
# Someone who breaks into the program is not an administrator of the container.
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# New database changes are applied first. If one fails, the server does not start.
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node dist-server/server.mjs"]
