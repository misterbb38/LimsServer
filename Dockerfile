# Image de production de l'API Bioram (Express + Mongoose).
# Chromium est installe par le systeme pour la generation de PDF (Puppeteer).
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-dejavu-core ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
# Dossiers de fichiers deposes (montes en volumes persistants).
RUN mkdir -p uploads ordonnances resultatExterne

EXPOSE 5000
CMD ["node", "server.js"]
