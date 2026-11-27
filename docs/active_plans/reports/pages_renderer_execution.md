# Pages renderer execution ledger

Local delivery passed on November 26, 2026. This ledger records the evidence and
remaining platform limits for [pages_renderer.md](../../archive/pages_renderer.md).

## Milestone status

| Milestone | Outcome | Dependencies | Owner | Status | Verification and evidence | Review |
| --- | --- | --- | --- | --- | --- | --- |
| M1 | Native reference | Corpus and PG 2.21 | `native` | Verified | `bash tests/native/run.sh` rendered 94 of 94 files at seed 1234. The reference includes 11 diagnostic and 83 gradable fixtures, 82 full-credit and 26 partial-credit cases, and nine fixtures with generated PNGs. | Independent reference and unchanged source checks passed. |
| M2 | Container-free Perl/Wasm build | M1 engine pin | `compiler` | macOS build verified | The clean macOS arm64 build and the full `npm run prepare:pages` command passed. Runtime checks passed for Storable, Socket, YAML, HTML::Parser, and GD. The radio fixture rendered and scored 1. | Ubuntu 24.04 build prerequisites were reviewed. The Linux build is unverified. |
| M3 | HTML entity encoding | M2 | `xs_html` | Verified | All 482 upstream native tests passed. The linked runtime passed HTML::Parser and HTML::Entities execution. | An independent 94-file comparison found exact initial answer data and 91 byte-identical bodies. Three diagnostic fixtures required environment-path or pointer normalization. |
| M4 | Generated graphics | M2 | `xs_gd` | Verified | The worker prepares `/workspace/tmp/images` before PG runs. PG uses that existing directory, keeping its `chown` path out of the WASI run. | All 10 generated PNGs across nine fixtures were byte-identical to native output and matched dimensions and decoded RGBA in offline Chromium. |
| M5 | Wasm trap resolution | M2 | `engine` | Verified | The PG 2.17 probe trapped during `list_all_macros`, then trapped on interpreter reuse. The linked runtime rendered all 94 fixtures twice in one interpreter, and all three affected fixtures individually. Offline Chromium restarted after a timeout and rendered a companion image with zero network requests. | An independent direct run rendered all 94 with the same linked Wasm. |
| M6 | Editor shell and local files | None | `editor` | Verified | Isolated Chromium checks confirmed byte-exact UTF-8 and CRLF downloads, draft preservation on cancelled Open, and stacked layout at 390 px. | Independent editor and draft-safety checks passed with renderer stubs. |
| M7 | Render and answer flow | M2, M6 | `preview`, with `editor` and `engine` | Verified | The production preview preserves duplicate form values and PG answer order. A failed replacement keeps the last working preview. The local browser smoke exercised editable drafts, offline scoring, and download. | Independent clean-copy smoke and corpus replay passed. |
| M8 | Local math and PG widgets | M7 | `preview` | Verified | Chromium exercised MathJax, enzyme Run/Pause/Reset, GraphTool point input, and ordering. The ordering Help opens a native dialog and MathJax runs for drag labels. | Independent clean-copy smoke and corpus replay passed. |
| M9 | Local RDKit | M7 | `rdkit` | Verified | Offline Chromium drew 27 nonempty canvases across all 10 affected native PG fixtures. Both full browser replays checked RDKit offline. | Independent specification and quality checks passed in isolation. |
| M10 | Local JSmol and lysozyme | M7 | `jsmol` | Verified | The bundled 2LYZ model drew 1,001 atoms in each of the five native PG scenes. Chromium checked offline rotation, including in the full browser replays. | Independent scene and rotation checks passed. |
| M11 | Offline corpus parity | M1, M3-M10 | `corpus` | Verified | The built editor matched native PG 2.21 on all 94 fixtures at seeds 1234 and 4321. Each run passed 275 answer checks with zero offline HTTP attempts or fixture failures. | Independent direct Wasm and clean-copy Chromium reruns passed all 94 fixtures and 275 answer checks at seed 1234. |
| M12 | Legacy removal and local delivery | M11 | `build` | Verified | The legacy server, container and Kubernetes files, OPL browser, and gallery are removed. A copy without `.git` passed offline `npm ci`, local code checks, static build, two Chromium smoke tests, and the full browser replay. | Artifact contents, notices, root workflow seed, source footprint, and zero Git invocations in the independent rerun were verified. |

The runtime preparation and Pages build share the generated cache at `.cache/pg-pages/runtime`.
It holds the browser runtime, Wasm, staged guest files, and Perl entry point. Keep it outside
the maintained source inventory. Only the runtime assets used by the site belong in `dist/`.

## Decisions and propagation

| Decision | Resulting constraint | Affected milestones | Confirmation and evidence | Outcome |
| --- | --- | --- | --- | --- |
| D1 | Pin PG 2.21 at `726ff42840f968a1d6dfcc270c23c297e1d963f4` and preserve corpus source bytes. | M1-M5, M7-M11 | The native report holds the PG revision and SHA-256 of each problem. | All browser input hashes matched. |
| D2 | Deliver a locally verified artifact. Keep `deploy-pages.yml` at the repository root as a manual activation seed. Run Playwright locally. | M1-M12 | The seed installs npm dependencies, prepares runtime assets, builds, uploads, and deploys. | Local seed and artifact checks passed. |
| D3 | Disable browser networking after Ready. Bundle MathJax, PG widgets, RDKit, JSmol, and the 2LYZ model. | M6-M12 | Offline component checks passed in Chromium. | Both full browser seeds and the independent replay passed. |
| D4 | Use TypeScript and Perl's C runtime compiled to WASI. The Rust guides are unnecessary for this fork. | M2, M12 | The runtime build has no Rust toolchain dependency. | The source inventory omits the Rust guides. |
| D5 | Maintain one npm project at the root. The shipped Perl adapter and compatibility modules live in `src/perl/`. Engineering, asset preparation, and local static serving live in `devel/`. | M2, M5, M7, M12 | The root build stages application runtime files from `src/`. The legacy `public/` tree and its manifest have been removed. | The clean copy contains the sole root manifest and lockfile. |
| N1 | Preserve native GraphTool grading at seed 1234. Exercise both in-range and out-of-range point submissions. | M1, M7, M8, M11 | Native PG scores both zero and returns `Place exactly one point using the point tool.` The unchanged checker at `webwork_examples/titration_buffer_graph_tool.pg:87` accounts for both results. | Browser submissions matched native scores and feedback. |
| N2 | Start native Perl and browser Perl with `PERL_HASH_SEED=0` and `PERL_PERTURB_KEYS=0`. The native runner always reads the pinned PG archive. | M1, M5, M11 | These settings make the ionic-bond answer choices repeatable in observed order. | Native and browser choice order matched. |
| O1 | Carry PG's `ANSWER_ENTRY_ORDER` into the answer summary. | M7, M11 | In `matching_from_web.pgml`, the Perl answer hash listed answers out of PG's entry order. | Browser summary rows matched native entry order. |

## Reference evidence

From the repository root, generate the native development report in
`.cache/pg-pages/native-reference.json`.

```bash
bash tests/native/run.sh
```

The Wasm built by the full macOS preparation command has SHA-256
`3197d711e9cb64b1bb21d8032a7326cd7183dd9eb5edec3f8d0e176f2d68052e`.
Earlier macOS builds produced the same 17,611,788-byte size with different hashes.

The replay writes `browser-corpus.json` for seed 1234 and `browser-corpus-4321.json`
for seed 4321 under `.cache/pg-pages/`. The same directory holds the independent
`browser-corpus-clean-1234.json` replay. The Chromium smoke run passed both tests.
See [USAGE.md](../../USAGE.md) for build and replay commands.

The diagnostic fixture `check_pg_macro_status_v2.18.pg` looks up `nicetables.pl`.
PG ships `niceTables.pl`. Native Perl on the local case-insensitive APFS volume
finds it, while the case-sensitive WASI filesystem reports it missing, as Linux
would. The corpus comparison accounts for this filesystem difference in that fixture.

The test comparator removes inline event handlers from a detached copy of the
native snapshot before sending it to the preview frame. This prevents the test
markup for `list_all_macros.pg` from causing a spurious preview CSP warning.

Chromium runs locally. Firefox and WebKit aborted before the test page opened
under the local shell sandbox. The Linux x86-64 build remains unverified on the
macOS arm64 host.

Two inherited test root resolvers indirectly invoked read-only `git rev-parse`
during early checks. The Pages test paths now resolve the root from their
source files. No Git writes, staging, or publishing occurred.

## Delivery sizes

| Scope | Files | Bytes | Gzip bytes |
| --- | ---: | ---: | ---: |
| Podman source baseline | 188 | 2,558,221 | |
| Static renderer source | 157 | 1,165,347 | |
| Chromium requests through Ready | 17 | 40,655,700 | 12,365,481 |
| Complete `dist/` | 30 | 40,975,862 | 12,441,679 |

The source inventory excludes generated files, installed dependencies, and private
inputs. Startup uses successful browser requests from the local project subpath.
Gzip figures sum separately compressed files to estimate transfer size.
