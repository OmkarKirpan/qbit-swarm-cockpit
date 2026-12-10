FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY public/ ./public/
COPY src/ ./src/
RUN npm run build

FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache su-exec
ENV DATA_DIR=/data PORT=4777 NODE_ENV=production PUID=1000 PGID=1000
COPY server.mjs mcp-server.mjs demo-qbit.mjs package.json ./
COPY --from=build /app/dist/ ./dist/
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# Strip CRLF in case the script was checked out on Windows.
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh \
  && chmod +x /usr/local/bin/docker-entrypoint.sh \
  && mkdir -p /data
VOLUME ["/data"]
EXPOSE 4777
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(r => { if (!r.ok) process.exitCode = 1 }).catch(() => { process.exitCode = 1 })"]
# Starts as root only to fix /data ownership, then drops to PUID:PGID (see docker-entrypoint.sh).
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.mjs"]
