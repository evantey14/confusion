FROM oven/bun:1-alpine
WORKDIR /app
COPY server.ts ./
COPY public ./public
RUN mkdir -p /data
ENV DB_PATH=/data/confusion.db
EXPOSE 3000
CMD ["bun", "server.ts"]
