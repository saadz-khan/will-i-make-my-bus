# One file, three images: `--target node` (API, planner, sender), `--target python` (collector, nightly learning), `--target edge` (page, cache).
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:24-alpine AS node
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY api ./api
COPY notifier ./notifier
COPY ops ./ops
COPY shared ./shared
COPY model/check.ts model/judge.ts ./model/
COPY model/first ./model/first
USER node
CMD ["node", "api/server.ts"]

FROM python:3.11-slim AS python
WORKDIR /app
COPY ingest ./ingest
COPY model/learn.py ./model/learn.py
USER 1000
CMD ["python", "ingest/run.py"]

FROM node:24-alpine AS page
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY shared ./shared
COPY web ./web
RUN node web/build.mjs

FROM nginx:1.30.6 AS edge
COPY deploy/edge.conf /etc/nginx/nginx.conf
COPY --from=page /app/web/dist /web
USER nginx
