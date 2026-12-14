# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Mykhailo Zvir
# The public demo: the dashboard as static files, built from the committed results. No model, no database, no secrets.
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /src
COPY . .
RUN pnpm install --frozen-lockfile --filter @flowpilot/dashboard... && pnpm --filter @flowpilot/dashboard build

FROM nginxinc/nginx-unprivileged:alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/apps/dashboard/out /usr/share/nginx/html
EXPOSE 8080
