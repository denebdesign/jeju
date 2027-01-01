# Stage 1: Build Vite React frontend + Express API proxy server
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json ./
RUN npm install --legacy-peer-deps

COPY . .

ARG VITE_PROXY_BASE_URL=""
ENV VITE_PROXY_BASE_URL=${VITE_PROXY_BASE_URL}

RUN npm run build

# Stage 2: Production runtime serving /api/* and dist/ on Cloud Run port 8080
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json ./
RUN npm install --omit=dev --legacy-peer-deps

COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server

EXPOSE 8080
CMD ["node", "dist-server/server.js"]
