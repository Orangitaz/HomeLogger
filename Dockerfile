FROM node:22-alpine
WORKDIR /app
COPY server.js VERSION ./
COPY lib ./lib
COPY public ./public
ENV DATA_DIR=/data PORT=3000
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -q --spider http://127.0.0.1:${PORT}/api/health || exit 1
CMD ["node", "server.js"]
