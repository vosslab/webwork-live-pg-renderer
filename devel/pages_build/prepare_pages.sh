#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

node devel/pages_runtime/pg_profile.mjs id >/dev/null
mkdir -p .cache/pg-pages/runtime
bash devel/pages_runtime/build_wasi.sh "$PWD/.cache/pg-pages/runtime/zeroperl.wasm"
node devel/pages_runtime/stage_runtime.mjs
node devel/pages_build/prepare_core.mjs
node devel/pages_assets/prepare_rdkit.mjs
node devel/pages_assets/prepare_jsmol.mjs
