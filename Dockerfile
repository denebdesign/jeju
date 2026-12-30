# Stage 1: Build Vite React app (Node 22 for Vite 8 compatibility)
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json ./
RUN npm install --legacy-peer-deps

COPY . .

ARG VITE_PROXY_BASE_URL=""
ARG VITE_DATA_MODE="mock"
ENV VITE_PROXY_BASE_URL=${VITE_PROXY_BASE_URL}
ENV VITE_DATA_MODE=${VITE_DATA_MODE}

RUN npm run build

# Stage 2: Serve static bundle on Cloud Run default port 8080
FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html

RUN printf 'server {\n\
  listen 8080;\n\
  server_name _;\n\
  root /usr/share/nginx/html;\n\
  index index.html;\n\
\n\
  gzip on;\n\
  gzip_types text/plain text/css application/json application/javascript text/xml application/xml image/svg+xml;\n\
\n\
  location /assets/ {\n\
    expires 1y;\n\
    add_header Cache-Control "public, immutable";\n\
  }\n\
\n\
  location / {\n\
    try_files $uri $uri/ /index.html;\n\
  }\n\
}\n' > /etc/nginx/conf.d/default.conf

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
