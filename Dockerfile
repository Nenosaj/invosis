FROM node:22-slim

WORKDIR /app

# better-sqlite3 needs build tools to compile its native binding
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY src ./src
COPY public ./public

ENV DATA_DIR=/app/data
ENV PORT=3000
EXPOSE 3000

VOLUME ["/app/data"]

CMD ["node", "src/server.js"]
