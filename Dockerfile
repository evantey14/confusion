FROM oven/bun:1-alpine
WORKDIR /app
COPY server.ts ./
COPY public ./public
RUN mkdir -p /data
ENV DB_PATH=/data/confusion.db
EXPOSE 3000
# 127.0.0.1, not localhost: Alpine resolves localhost to ::1 and the check fails.
HEALTHCHECK CMD wget -qO /dev/null http://127.0.0.1:3000/ || exit 1
CMD ["bun", "server.ts"]
