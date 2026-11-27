# Plan: Test WeBWorK PG in the browser

## Goal and context

Find out whether a static GitHub Pages site can run the existing WeBWorK PG engine,
render an edited problem, and check answers with the same results as the native
renderer. A local static harness provides the first test of that architecture.

## Design philosophy

Port Perl and its dependencies around the PG engine. Use unchanged engine and
problem files and compare the output against a real native render.

## Scope

Use the tracked radio-button example and the DNA problem shown in the README.
Hold the PG revision, seed, and answer choices fixed across environments for
each comparison. Include an edit to the DNA prompt and repeat the browser
checks with the network disabled after startup.

## File scope

| File or directory | Intended change | Canonical source, for generated output |
| --- | --- | --- |
| `devel/pg_pages_probe/` | Capture native results, build Perl for Wasm, and run a static browser comparison. | Existing engine and problem files, pinned interpreter source |
| `dist_pg_probe/` | Stage local test assets. | Probe sources and locally supplied runtime dependencies |

## Milestones

| M | Title | Summary | Goal |
| --- | --- | --- | --- |
| 1 | Native reference | Render both problems and the edited DNA prompt. Capture choice order and preview and submit results for fixed answers. | Establish a reproducible comparison. |
| 2 | Browser render | Load unchanged PG in a worker using a custom Perl/WASI build. Check the Emscripten-based WebPerl candidate if blockers remain. | Evaluate the same problems and answers with real PG. |
| 3 | Feasibility result | Compare problem content, radio-button order, and answer results on a repository-style subpath. Record concrete blockers and runtime payload size. | Establish which behavior is proven for a fully static site. |

## Outcome

Chromium matched the native renderer on all three fixtures with networking
disabled after startup. The original probe staged 20.3 MB of assets, or 6.2 MB
with each file gzipped locally. The Wasm binary accounted for 15.7 MB of the raw
total. The app's architecture documents the probe's OPL external-image scan.
[CODE_ARCHITECTURE.md](../CODE_ARCHITECTURE.md#offline-asset-scope)

*Plan created with `vosslab-skills:medium-plan-drafter`.*
