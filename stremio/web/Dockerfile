# The Stremio web app, built from Stremio's own source and served by the repo's own http_server.js,
# following the repo's Dockerfile (Node builder, then express). Stremio publishes no prebuilt web image.
# Four changes:
# 1. a <link> to the dashboard theme (stremio/theme/stremio.css, mounted at run time);
# 2. Stremio's core asks the stream add-on through Caddy, from myserver's connection (addon-fetch.js);
# 3. every stream that isn't a torrent plays through the streaming server's conversion;
# 4. a browser on Stremio's default streaming server switches to myserver's.
# 2 to 4 fix "No audio in the browser" (../README.md).
#
# Checked against stremio-web v6.1.3 (30 Nov 2026): Node 22 (.nvmrc), pnpm 11.8.0 (packageManager,
# via corepack), "pnpm build" writes build/, and webpack.config.js runs "git rev-parse HEAD", so the
# build needs a git checkout, not a source tarball. To update: README.md, "Updating".
ARG STREMIO_WEB_TAG=v6.1.3
ARG STREMIO_WEB_COMMIT=335a597a751376409dc2155f228a9d54e8886b5e

FROM node:22-alpine AS build
ARG STREMIO_WEB_TAG
ARG STREMIO_WEB_COMMIT
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN apk add --no-cache git && corepack enable
WORKDIR /src
# Stops the build if the tag ever points at a different commit.
RUN git clone --depth 1 --branch "$STREMIO_WEB_TAG" https://github.com/Stremio/stremio-web.git . \
 && test "$(git rev-parse HEAD)" = "$STREMIO_WEB_COMMIT"
RUN pnpm install --frozen-lockfile
# The theme goes after the app's own stylesheet. Linked in the template, so the service worker's
# precache list matches the page it serves. The grep stops the build if the template changed shape.
RUN sed -i 's#</head>#<link rel="stylesheet" href="bserver-theme/stremio.css"></head>#' src/index.html \
 && grep -q 'bserver-theme/stremio.css' src/index.html
# "No audio in the browser" (../README.md): some stream add-ons tie each stream link to the
# connection that asked for it, and the streaming server is what opens the link. So:
# - the worker bundle runs addon-fetch.js first: the add-on's stream lookups go through Caddy, from myserver;
# - the player gets an empty list of formats the browser can play as they are, so every stream that
#   isn't a torrent goes through the server's conversion (video copied, audio to AAC when needed);
# - a browser on Stremio's default streaming server (127.0.0.1, put back by every Stremio sign-in and
#   sign-out) switches to myserver's, so the player never plays an add-on link itself for want of one.
# replace_once stops the build unless the old text is there exactly once (the line changed shape).
COPY addon-fetch.js src/bserver-addon-fetch.js
RUN replace_once='const fs = require("fs"); const [file, from, to] = process.argv.slice(1); const text = fs.readFileSync(file, "utf8"); if (text.split(from).length !== 2) { console.error(file + ": expected exactly once: " + from); process.exit(1); } fs.writeFileSync(file, text.replace(from, () => to));' \
 && node -e "$replace_once" webpack.config.js \
      "worker: './node_modules/@stremio/stremio-core-web/worker.js'" \
      "worker: ['./src/bserver-addon-fetch.js', './node_modules/@stremio/stremio-core-web/worker.js']" \
 && node -e "$replace_once" src/routes/Player/Player.js \
      "forceTranscoding: forceTranscoding || casting," \
      "forceTranscoding: forceTranscoding || casting, formats: isTorrent ? undefined : []," \
 && grep -q 'const isTorrent = typeof player.selected?.stream.infoHash' src/routes/Player/Player.js \
 && node -e "$replace_once" src/App/SearchParamsHandler.js \
      "const onConfirm = React.useCallback(() => {" \
      "React.useEffect(() => { if (DEFAULT_STREAMING_SERVER_URLS.has(normalize(profile.settings.streamingServerUrl))) apply('https://stremio-server.example.com/', { save: true, notify: false }); }, [apply, profile.settings.streamingServerUrl]); const onConfirm = React.useCallback(() => {"
RUN pnpm build

# http_server.js needs express 4 (the repo's Dockerfile installs express@4); pinned here.
FROM node:22-alpine AS server
WORKDIR /app
RUN npm install --omit=dev --no-audit --no-fund express@4.22.3

FROM node:22-alpine
# Express's error pages show stack traces unless this is set.
ENV NODE_ENV=production
WORKDIR /var/www/stremio-web
COPY --from=server /app/node_modules node_modules
COPY --from=build /src/http_server.js ./
COPY --from=build /src/build build
# The image's own unprivileged user (uid 1000).
USER node
EXPOSE 8080
CMD ["node", "http_server.js"]
