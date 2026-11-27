# File structure

## Application and build

- [src/](../src/) holds the editor, worker client, and sandboxed preview. The shipped Perl
  adapter and its guest compatibility modules live in [src/perl/](../src/perl/).
- [devel/](../devel/) holds build scripts for the Perl/Wasm runtime, offline assets, and static site.
- [package.json](../package.json) defines the npm commands and dependencies.
- [build_github_pages.sh](../build_github_pages.sh) assembles the prepared runtime and browser
  bundles into `dist/`.
- [deploy-pages.yml](../deploy-pages.yml) is the root workflow seed for manual Pages activation.
- [MultipleChoiceRadio.pg](../MultipleChoiceRadio.pg) is the editor's bundled example.

## Verification and outputs

- [bpw-problems.txt](../bpw-problems.txt) lists release fixtures relative to the biology-problems checkout.
- [tests/native/](../tests/native/) captures references from native PG and prepares test inputs.
- [tests/playwright/](../tests/playwright/) contains browser smoke checks and corpus comparisons.
- `.cache/pg-pages/` holds prepared dependencies, generated runtime files, and acceptance reports.
- `dist/` contains the site to serve over HTTP.

## Documentation map

- [README.md](../README.md) describes the editor and its quick start.
- [USAGE.md](USAGE.md) covers local use and corpus checks.
- [CODE_ARCHITECTURE.md](CODE_ARCHITECTURE.md) describes the renderer and offline asset boundary.
- [CHANGELOG.md](CHANGELOG.md) records project changes.
- [archive/pages_renderer.md](archive/pages_renderer.md) is the completed Pages migration plan.
