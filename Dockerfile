# awesome-things on Things Cloud — no Mac, no Things3 app, no AppleScript.
# The cloud backend talks to the sync server the Things apps use, so the container
# only needs a Things Cloud account. See docs/guideline.md → "Cloud backend".
FROM oven/bun:1-alpine

# "Today" is the user's today: TZ needs the zone database.
RUN apk add --no-cache tzdata

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile
COPY src ./src

# /data keeps the replayed account between restarts; without it every start
# downloads the whole Things history again.
RUN mkdir -p /data && chown bun:bun /data
VOLUME /data

ENV NODE_ENV=production \
    AWESOME_THINGS_BACKEND=cloud \
    AWESOME_THINGS_PORT=32123 \
    XDG_DATA_HOME=/data \
    HOME=/data

USER bun
EXPOSE 32123
CMD ["bun", "run", "src/server.ts"]
