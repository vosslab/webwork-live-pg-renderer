#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

./build_github_pages.sh
exec node devel/pages_build/serve_dist.mjs "${PORT:-8000}"
