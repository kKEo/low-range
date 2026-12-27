# The game server as a container image. It has no packages to install: Node.js 24 brings all it uses.
# Try it here:  make image && make container      (Podman; on the server Docker runs it, see deploy/README.md)
FROM docker.io/library/node:24-alpine

ENV NODE_ENV=production HOST=0.0.0.0 PORT=8400 DATA_DIR=/data
WORKDIR /app
# Only what the server and the page need; .dockerignore leaves the rest out.
COPY --chown=root:root . .
RUN install -d -o node -g node -m 700 /data /backups

# The commit this is built from, for the record of what goes on. It is another one each time, so nothing below is worth caching.
ARG VERSION=
ENV VERSION=$VERSION

USER node
EXPOSE 8400
# SIGTERM: no new games, and the server ends with its last game (DRAIN_MINUTES at most). SIGINT ends it at once.
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--no-warnings", "server/server.mjs"]
