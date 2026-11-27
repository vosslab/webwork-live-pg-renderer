#!/bin/sh
# This file is vendored. Local changes can and will be overwritten by propagation.

# setup_typescript.sh - one-time TypeScript setup.
# Run after cloning, or whenever node_modules is missing.
#
# Installs dependencies from package-lock.json. Packages currently
# required by check_codebase.sh:
#   - typescript          (tsc)
#   - oxlint, oxlint-tsgolint (typed Oxlint)
#   - prettier            (format check)
#   - tsx                 (node --import tsx runtime loader so
#                          .mjs tests can import .ts source modules; not
#                          to be confused with tsc, the TypeScript
#                          compiler binary shipped inside the typescript
#                          package)
set -e

cd "$(dirname "$0")/.."

if ! command -v npm >/dev/null 2>&1; then
	echo "ERROR: npm not found. Install Node.js first, for example: brew install node" >&2
	exit 1
fi

if [ ! -f package.json ]; then
	echo "ERROR: package.json missing." >&2
	exit 1
fi

echo "Installing npm dependencies..."
npm ci --no-audit

echo "Setup complete."
echo "  npm run check - typecheck, typed lint, format-check, and tests"
echo "  ./devel/setup_playwright.sh - install Playwright browsers, optional"
