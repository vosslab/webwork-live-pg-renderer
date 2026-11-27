# Repository guidelines

## Project scope

- The app is a static PG and PGML editor and preview for GitHub Pages.
- Browser code lives in `src/`. Runtime and asset preparation live in `devel/`.
- Use the pinned upstream PG engine and preserve input problem bytes.
- Prepare generated runtime files in the local cache. The release artifact includes the parts
  the app uses. Keep native captures and corpus inputs outside the release artifact.

## Build and verification

- Use `npm ci --no-audit`, `npm run prepare:pages`, and `./build_github_pages.sh`.
- Run `./check_codebase.sh` and the browser smoke tests after code changes. See
  [docs/USAGE.md](docs/USAGE.md) for the full corpus checks.
- Serve the generated `dist/` directory for browser verification.
- Record changes in [docs/CHANGELOG.md](docs/CHANGELOG.md).

## Coding style and environment

- Use [docs/REPO_STYLE.md](docs/REPO_STYLE.md) for project conventions,
  [docs/TYPESCRIPT_STYLE.md](docs/TYPESCRIPT_STYLE.md) for TypeScript,
  [docs/WEB_STYLE.md](docs/WEB_STYLE.md) for the browser, and
  [docs/MARKDOWN_STYLE.md](docs/MARKDOWN_STYLE.md) for documentation.
- Write Perl with `strict` and `warnings`. Keep adapter changes outside upstream PG.
- Use [docs/PYTHON_STYLE.md](docs/PYTHON_STYLE.md) for Python. On this Mac, use
  `/opt/homebrew/opt/python@3.12/bin/python3.12` (Homebrew Python 3.12).
