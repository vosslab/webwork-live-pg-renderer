#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

if [[ ${1:-} == --help || ${1:-} == -h ]]; then
	printf 'Usage: ./update_dependencies.sh\n'
	exit 0
fi
if [[ $# -ne 0 ]]; then
	printf 'Run ./update_dependencies.sh to update the root npm package.\n' >&2
	exit 2
fi

python=python3
if [[ -x /opt/homebrew/opt/python@3.12/bin/python3.12 ]]; then
	python=/opt/homebrew/opt/python@3.12/bin/python3.12
fi

printf '==> Refresh direct requirements\n'
"$python" devel/sync_typescript_package_pins.py --apply
"$python" devel/check_typescript_package_policy.py package.json
printf '==> Install current dependencies and audit\n'
npm install --strict-peer-deps --no-audit
"$python" devel/check_typescript_package_policy.py --check-resolved-freshness package.json
npm audit
printf '==> Check code and assemble Pages\n'
./check_codebase.sh
./devel/pages_build/prepare_pages.sh
./build_github_pages.sh
printf '==> Prove the lockfile installs cleanly\n'
npm ci --no-audit
