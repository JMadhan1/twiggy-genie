# ---------- Stage 1: build the web app ----------
FROM node:22-slim AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---------- Stage 2: runtime (server + built web) ----------
FROM node:22-slim AS runtime
ENV NODE_ENV=production
# openssl is needed by Prisma's query engine
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

WORKDIR /app/server
COPY server/package.json server/package-lock.json* ./
# prisma and tsx run at boot but are devDependencies, which production installs skip
RUN npm install --include=dev --no-audit --no-fund
COPY server/ ./
RUN npx prisma generate

# dataset, evals, and the built web (paths mirror the repo layout)
COPY data/ /app/data/
COPY evals/ /app/evals/
COPY --from=web /app/web/dist /app/web/dist

RUN chmod +x /app/server/docker-entrypoint.sh
EXPOSE 8080
CMD ["/app/server/docker-entrypoint.sh"]
