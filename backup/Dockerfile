# The nightly Firestore export (docs/adr/0004). Build context: this folder (backup/).
FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY *.ts ./
ENV TZ=Europe/Paris
# Runs as root: the service account key on the NAS is root-owned, mode 600.
CMD ["node", "run-loop.ts"]
