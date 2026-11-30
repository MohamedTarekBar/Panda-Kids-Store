FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/seed-data.json /app/src/theme.json ./src/
USER node
EXPOSE 4000
# Migrations run automatically at boot (MIGRATE_ON_BOOT=true by default).
CMD ["sh", "-c", "if [ \"$SEED_ON_BOOT\" = \"true\" ]; then node dist/seed.js; fi; node dist/index.js"]
