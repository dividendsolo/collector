FROM oven/bun:1.4.1-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --production
COPY tsconfig.json ./
COPY lib ./lib
COPY store ./store
RUN bun build store/server.ts store/seed.ts --outdir dist --target bun

FROM oven/bun:1.4.1-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN mkdir -p /data && chown bun:bun /data
COPY --from=build /app/dist ./dist
COPY store/migrations ./dist/migrations
USER bun
EXPOSE 4100
CMD ["bun", "dist/server.js"]
