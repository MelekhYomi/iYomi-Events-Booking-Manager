# VibeGate — Fly.io image for the persistent Node + SQLite server (Option C).
# The app has zero npm runtime dependencies, so the image needs no install
# step: copy the runtime trees and start the same `npm start` used locally.
FROM node:22-bookworm-slim

# Work inside /app (Fly mounts the persistent volume separately at /data).
WORKDIR /app

# Copy only what the server runs: package metadata (type: module, scripts),
# src/ (server + services + schema), scripts/ (the judge seed runs in here),
# and public/ (the browser UI served by app.js).
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY public ./public

# Fly's proxy targets internal_port 8080 (see fly.toml); PORT is also set
# there. EXPOSE is documentation for humans/tooling, not the binding itself.
EXPOSE 8080

# Run as root inside the Fly Machine's isolated microVM: the mounted volume
# (/data) arrives root-owned, and the app must create ticketing.db there.
# This is a single-tenant assessment deployment, not a multi-tenant service.
USER root

# Start exactly as local development does (node:sqlite warning suppressed).
CMD ["npm", "start"]
