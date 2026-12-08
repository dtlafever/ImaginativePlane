#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 ]]; then
  printf 'Usage: %s <community-commit> <first-wiki-commit> <candidate-commit>\n' "$0" >&2
  exit 2
fi

root=$(git rev-parse --show-toplevel)
community=$(git -C "$root" rev-parse --verify "$1^{commit}")
first_wiki=$(git -C "$root" rev-parse --verify "$2^{commit}")
candidate=$(git -C "$root" rev-parse --verify "$3^{commit}")
snapshot_dir=$(mktemp -d)
snapshot_dir=$(cd "$snapshot_dir" && pwd -P)
project="plane-wiki-upgrade-$$"
cat > "$snapshot_dir/compose-build.yml" <<'YAML'
services:
  api-tests:
    image: ${WIKI_REHEARSAL_IMAGE}
    build:
      context: ${WIKI_REHEARSAL_CONTEXT}
YAML
export WIKI_REHEARSAL_IMAGE="$project-candidate"
export WIKI_REHEARSAL_CONTEXT="$snapshot_dir/candidate/apps/api"
compose=(docker compose --project-name "$project" -f "$root/docker-compose-test.yml" -f "$snapshot_dir/compose-build.yml")

cleanup() {
  "${compose[@]}" down -v --remove-orphans >&2 || true
  docker image rm "$project-community" "$project-wiki" "$project-candidate" >&2 || true
  rm -r -- "$snapshot_dir"
}
trap cleanup EXIT

printf 'Community %s\nFirst Wiki %s\nCandidate %s\n' "$community" "$first_wiki" "$candidate"
for stage in community wiki candidate; do
  case "$stage" in
    community) ref="$community" ;;
    wiki) ref="$first_wiki" ;;
    candidate) ref="$candidate" ;;
  esac
  mkdir "$snapshot_dir/$stage"
  git -C "$root" archive "$ref" apps/api | tar -xf - -C "$snapshot_dir/$stage"
  WIKI_REHEARSAL_IMAGE="$project-$stage" WIKI_REHEARSAL_CONTEXT="$snapshot_dir/$stage/apps/api" \
    "${compose[@]}" build api-tests
done
"${compose[@]}" up -d --wait test-db test-redis test-mq test-minio

postgres() {
  "${compose[@]}" exec -T test-db sh -c 'command=$1; shift; exec "$command" -U "$POSTGRES_USER" "$@"' -- "$@"
}

run_fixture() {
  local stage=$1 source=$2 mode=$3 database=$4 bucket=$5
  WIKI_REHEARSAL_IMAGE="$project-$stage" WIKI_REHEARSAL_CONTEXT="$snapshot_dir/$stage/apps/api" \
    "${compose[@]}" run --rm --no-deps \
    -v "$snapshot_dir/$stage/apps/api:/code" \
    -v "$snapshot_dir:/wiki-rehearsal" \
    -v "$root/apps/api/tests/wiki_upgrade_fixture.py:/rehearsal.py:ro" \
    -e WIKI_REHEARSAL_SOURCE="$source" -e WIKI_REHEARSAL_MODE="$mode" \
    -e WIKI_REHEARSAL_DB="$database" -e AWS_S3_BUCKET_NAME="$bucket" \
    api-tests sh -eu -c '
      export DATABASE_URL="postgresql://${POSTGRES_USER:-plane}:${POSTGRES_PASSWORD:-plane}@test-db:5432/$WIKI_REHEARSAL_DB"
      if [ "$WIKI_REHEARSAL_MODE" = verify ]; then
        WIKI_REHEARSAL_MODE=restore uv run --inexact python manage.py shell -c "exec(open(\"/rehearsal.py\").read())"
      fi
      uv run --inexact python manage.py migrate --noinput
      uv run --inexact python manage.py shell -c "exec(open(\"/rehearsal.py\").read())"
      if [ "$WIKI_REHEARSAL_MODE" = verify ]; then
        uv run --inexact python manage.py makemigrations --check --dry-run
      fi
    '
}

for stage in community wiki; do
  postgres createdb "${stage}_source"
  postgres createdb "${stage}_restored"
  run_fixture "$stage" "$stage" seed "${stage}_source" uploads
  postgres pg_dump -Fc "${stage}_source" > "$snapshot_dir/$stage.dump"
  postgres pg_restore -d "${stage}_restored" < "$snapshot_dir/$stage.dump"
  run_fixture candidate "$stage" verify "${stage}_restored" "restored-$stage"
done
