# Full-stack image: Fastify API + built Angular storefront (served by the API, same origin).
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./
RUN npx ng build

FROM node:22-alpine AS build
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production FRONTEND_DIST=/app/public
COPY backend/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/seed-data.json /app/src/theme.json ./src/
COPY --from=web /web/dist/frontend/browser ./public
USER node
EXPOSE 4000
CMD ["sh", "-c", "if [ \"$SEED_ON_BOOT\" = \"true\" ]; then node dist/seed.js; fi; node dist/index.js"]
