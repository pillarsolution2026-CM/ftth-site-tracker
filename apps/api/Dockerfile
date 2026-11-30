# syntax=docker/dockerfile:1
# Build context is the repository root:  docker build -f apps/api/Dockerfile .

FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo

# ---- deps: resolve the workspace from manifests only (best layer caching) ----
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/geo/package.json packages/geo/
# Dev dependency of the API's sync tests; pnpm needs every workspace package it names.
COPY packages/sync/package.json packages/sync/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @ftth/api... --store-dir /pnpm/store

# ---- build: compile @ftth/shared and @ftth/geo, then the API ----
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/geo packages/geo
COPY packages/sync packages/sync
COPY apps/api apps/api
RUN pnpm --filter @ftth/shared --filter @ftth/geo build && pnpm --filter @ftth/api build
# Self-contained production tree (workspace packages are copied in, dev dependencies dropped).
RUN pnpm --filter @ftth/api deploy --legacy --prod /out \
 && cp -r apps/api/dist /out/dist

# ---- runtime ----
FROM node:22-slim AS runtime
ENV NODE_ENV=production
# ADR-064: LibreOffice makes the PDF of the certificate Word documents (soffice --convert-to pdf)
# and, ADR-063 part 6, of the contractor certificate workbook (calc),
# with fonts that cover Arabic. Adds roughly 300-400 MB to the image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui libreoffice-calc-nogui \
      fonts-noto-core fonts-liberation fonts-dejavu-core fonts-hosny-amiri \
 && rm -rf /var/lib/apt/lists/*
# The unprivileged user writes LibreOffice's profile and caches under its home (each conversion
# also gets its own fresh profile directory in /tmp).
ENV SOFFICE_PATH=/usr/bin/soffice HOME=/home/node
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# File storage (ADR-012). A named volume mounted here copies this directory's owner on first use, so
# the unprivileged `node` user (uid/gid 1000) can write it. Group-writable + setgid so the CAD worker
# (uid 10001, run with `group_add: ['1000']` in compose) can add files next to the originals.
RUN mkdir -p /var/lib/ftth/storage \
 && chown node:node /var/lib/ftth/storage \
 && chmod 2775 /var/lib/ftth/storage
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]
