FROM node:24-alpine

WORKDIR /app
COPY api/package.json api/package-lock.json ./
RUN npm ci --omit=dev

COPY shared/ /shared/
COPY api/ ./

ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0
ENV KIYOVN_DATA_DIR=/data
ENV KIYOVN_DB_PATH=/data/kiyovn.sqlite

VOLUME ["/data"]
EXPOSE 3001
CMD ["node", "index.mjs"]
