# Character sheets: PocketBase (with JS hooks) + the web app, one image: ghcr.io/zkmenno/dnd-tracker.
# Built by CI (.github/workflows/deploy.yml) for arm64 and run on the shared server by AppInfra (github.com/zkMenno/AppInfra):
# service `dnd`, behind the shared Caddy at dungeontracker.com. Local build:  docker build -t dnd-tracker .
#
# What AppInfra runs it with: port 3000 (GET /health → 200), a named volume on /pb/pb_data (database, uploads,
# PocketBase's own nightly backups), a read-only filesystem except /tmp, APP_URL (or ORIGIN) = https://dungeontracker.com.

# REG: optional registry mirror prefix, e.g. mirror.gcr.io/library/ (default: Docker Hub)
# Base images are pinned by digest (#91): the tag says what it is, the digest makes every build use the same bytes
# (the multi-platform index, so arm64 and amd64 alike). To update one, take the new digest of the tag, e.g.
#   docker buildx imagetools inspect alpine:3.24 | grep -m1 Digest
# and replace it here; the tag alone is never enough. Alpine runtime: move on before its end of support.
ARG REG=

# Runs on Arm and x86 alike: every base image here ships both, the server is pure Go (SQLite included, no C),
# and the web app is plain files.
# GOARM64: the Arm instruction level the server binary may use. Hetzner CAX (Ampere Altra, Neoverse N1) is Armv8.2,
# which brings faster atomic instructions (LSE) that Go's runtime and SQLite locking use. Older Arm boards
# (Raspberry Pi 4 and earlier): build with --build-arg GOARM64=v8.0. On x86 servers it's ignored.
ARG GOARM64=v8.2

# 0. optional private modules (#651, tools/modules.js): their Go files, named for the server package. CI checks a module
#    out into modules/ (deploy.yml); the public build has none, and then /gomods is empty.
FROM ${REG}node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS mods
WORKDIR /app
COPY tools/modules.js ./tools/
COPY modules ./modules
RUN node tools/modules.js gocopy /gomods

# 1. PocketBase v0.40.x from source (same as the official binary, plus our flags). The Go version must match server/go.mod.
#    The tag names the patch release (#228): Go 1.27.3 or newer carries the fix for the eMudhra certificate authority
#    compromise, which our outgoing TLS (D&D Beyond, mail) relies on; the root certificates below come from this image.
FROM ${REG}golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS pb
ARG GOARM64
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/*.go ./
# Compiled once to nowhere, to fill Go's own cache: the build after it takes seconds.
RUN CGO_ENABLED=0 GOARM64=${GOARM64} go build -trimpath -ldflags "-s -w" -o /dev/null .
COPY --from=mods /gomods/ ./
RUN CGO_ENABLED=0 GOARM64=${GOARM64} go build -trimpath -ldflags "-s -w" -o /pocketbase .

# 1b. just that binary, for CI's tests (deploy.yml: --target pb-bin, exported to a folder; #34). Not in the image.
FROM scratch AS pb-bin
COPY --from=pb /pocketbase /pocketbase

# 1c. Go itself with the downloaded packages, for CI's Go tests (both workflows: --target go-bin; #1231): the runner's own Go
#     is older than server/go.mod's. Not in the image. --chmod: Go keeps the packages in read-only folders, and CI's user
#     couldn't write the files into those.
FROM scratch AS go-bin
COPY --from=pb /usr/local/go /go
COPY --chmod=755 --from=pb /go/pkg/mod /mod

# 2. the web app (engine + packs + pages) and the server hooks, with their texts (src/text/*.json, tools/text.js)
#    filled in: the build writes dist/web and dist/pb_hooks. npm ci --omit=dev installs only esbuild (the build minifier,
#    kept in dependencies; --ignore-scripts: nothing here needs an install script, esbuild's binary comes as its platform package)
FROM ${REG}node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src ./src
COPY packs ./packs
COPY data ./data
COPY web ./web
COPY server/pb_hooks ./server/pb_hooks
COPY modules ./modules
COPY tools/build.js tools/looks.js tools/text.js tools/text-placeholders.json tools/modules.js ./tools/
RUN node tools/build.js

# 3. runtime: Alpine 3.24, supported until 1 June 2028 (alpinelinux.org/releases; 3.20 ran out in April 2026, #91)
FROM ${REG}alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
# HTTPS root certificates from the Go image (no package downloads needed at this stage)
COPY --from=pb /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
RUN adduser -D -u 10001 pb && mkdir -p /pb/pb_data && chown pb:pb /pb /pb/pb_data
WORKDIR /pb
COPY --chown=pb:pb --from=pb /pocketbase /pb/pocketbase
COPY --chown=pb:pb server/pb_migrations /pb/pb_migrations
COPY --chown=pb:pb --from=web /app/dist/pb_hooks /pb/pb_hooks
COPY --chown=pb:pb --from=web /app/dist/web /pb/pb_public
# GIT_SHA: the commit this image is built from (CI passes it), served as /version so a deploy can wait for the new build
# to answer rather than any build (#91). No file extension: the server sends it with no-cache. Local builds: "dev".
# Its own step after the COPYs, so only this tiny layer changes from one commit to the next.
USER pb
ARG GIT_SHA=dev
RUN printf '%s\n' "$GIT_SHA" > /pb/pb_public/version
EXPOSE 3000
VOLUME /pb/pb_data
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["/pb/pocketbase", "serve", "--http=0.0.0.0:3000", "--dir=/pb/pb_data", "--hooksDir=/pb/pb_hooks", "--migrationsDir=/pb/pb_migrations", "--publicDir=/pb/pb_public"]
