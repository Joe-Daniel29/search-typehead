# Backend image. better-sqlite3 is a native addon, so on Alpine we install the
# build toolchain to compile it against musl libc.
FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache python3 make g++

# Install deps first (better layer caching — deps change less often than src).
COPY package*.json ./
RUN npm install --omit=dev

# App source + the dataset (ingested on first boot by the start command).
COPY src ./src
COPY data/count_1w.txt ./data/count_1w.txt

ENV PORT=3000
EXPOSE 3000

# Ingest is idempotent (skips if the table is already populated), so it's safe
# to run on every container start.
CMD ["sh", "-c", "node src/ingest.js && node src/server.js"]
