FROM oven/bun:1.4.1-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile

FROM deps AS build
WORKDIR /app
COPY next.config.ts tsconfig.json postcss.config.mjs instrumentation.ts ./
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts
RUN bun run build

FROM oven/bun:1.4.1-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=4000 HOSTNAME=0.0.0.0
RUN apk add --no-cache python3 git openssh-client github-cli su-exec
COPY bin/container-entrypoint /usr/local/bin/container-entrypoint
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY readers ./readers
COPY collect.py fallbacks.py stages.example.json ./
ARG COLLECTOR_COMMIT=""
LABEL dev.collector.commit=$COLLECTOR_COMMIT
EXPOSE 4000
ENTRYPOINT ["container-entrypoint"]
CMD ["bun", "server.js"]
