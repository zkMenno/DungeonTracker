#!/bin/bash
# After a deploy (.github/workflows/deploy.yml, both deploy jobs): waits until the site serves the build that was just
# deployed, not merely any build. An old container left running answers /health "ok" too, so /health alone went green
# on a failed swap (#70, #91). usage: bash tools/deploy-wait.sh <site url> <commit sha>
#   /version  the commit the image was built from (Dockerfile, GIT_SHA; sent with no-cache). Must equal <commit sha>.
#   /health   must answer too (the server and its database are up; server/pb_hooks/ddb.pb.js).
# Tries every 6 s for about 2 minutes, then fails with what the site last said. The query string is only there so no
# cache on the way can hand back an older answer.
url=${1:?site url}; want=${2:?commit sha}
got=""; health=no
for i in $(seq 1 20); do
  got=$(curl -fsS --max-time 10 -H 'Cache-Control: no-cache' "$url/version?ci=$i-$RANDOM" 2>/dev/null | tr -d '[:space:]')
  health=no; curl -fsS --max-time 10 "$url/health" >/dev/null 2>&1 && health=ok
  if [ "$got" = "$want" ] && [ "$health" = ok ]; then
    echo "$url serves build $want, /health ok"; exit 0
  fi
  sleep "${DEPLOY_WAIT_PAUSE:-6}"
done
echo "::error::$url is not serving build $want with a healthy server (last /version: ${got:-no answer}, /health: $health). The new container may not have started."
exit 1
