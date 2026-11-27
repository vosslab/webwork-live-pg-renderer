#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

rm -rf -- dist .cache/pg-pages test-results playwright-report
printf 'Removed Pages build and test artifacts.\n'
