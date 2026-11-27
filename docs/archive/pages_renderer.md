# Plan: Finish the self-contained GitHub Pages PG Renderer

## Context

`bpw-problems.txt` is the release corpus. All 94 files are available in the local biology-problems
checkout, including the six gallery examples. A native run with unchanged **PG 2.21 rendered all
94** at seed 1234. The earlier PG 2.17 Wasm probe rendered 65. Its failures identified missing
HTML and graphics dependencies, unavailable macros, and three Wasm traps.

Ten problems reference RDKit's CDN. The lysozyme problem references JSmol and the `2LYZ` structure.
Bundle those dependencies and preserve the original problem files.

## Objectives

- Finish the screenshot's editor and preview with local Open, Save, Render, Preview Answers, and
  Submit Answers.
- Match native PG rendering, answers, and interactive behavior across all 94 problems after the
  browser reports Ready and goes offline.
- Produce a verified `dist/` under a Pages-style project subpath and make the maintained source tree
  smaller than the Podman repository.
- Give the manager and subagents every input, command, and acceptance check needed to finish
  independently.

## Design philosophy

Use one PG engine, one editor, and one build. Fix differences in the Perl/Wasm runtime, asset
packaging, or preview adapter. Use the teaching corpus to decide which dependencies and
compatibility code earn a place. Keep the full corpus run as the release check and a small
browser suite for routine regressions.

## Scope

Build the local editor, offline preview, runtime, test runners, and Pages artifact. Remove
inherited server and library content after its useful assets and verification paths have
replacements.

## Non-goals

Git commands, staging, commits, pushes, GitHub settings, and live publishing. OPL browsing,
server APIs, course records, institutional grading, and compatibility claims beyond the tested
corpus.

## Architecture boundaries and ownership

### Mapping (milestones -> components)

| Milestones | Component | Contract |
| --- | --- | --- |
| M1-M5 | Native reference and Perl/Wasm | Same PG revision, source bytes, seed, options, and ordered answer values |
| M6-M10 | Editor and preview | Local files, isolated rendered output, and bundled interactive assets |
| M11-M12 | Acceptance and delivery | Reproducible corpus checks and a clean static build |

### File scope

| Area | Work |
| --- | --- |
| `src/` | Editor, typed worker adapter, preview, and local asset loading |
| `bpw-problems.txt` and `tests/` | Portable fixture paths, answer inputs, native comparator, and browser checks |
| Build tooling and docs | Runtime preparation, Pages artifact and workflow, legacy deletion, and reproducible usage instructions |

The manager gives subagents explicit file ownership, sequences shared changes, and assigns
independent reviews to agents who did not write the code under review. Reviews use runnable
commands and report the failing case when applicable. The manager routes failures back for
repair and reruns the affected checks. Browser clicks, file selection, layout inspection, and
release acceptance are agent tasks backed by recorded evidence.

## Milestone plan

| M | Title | Depends on | Deliverable and exit check |
| --- | --- | --- | --- |
| M1 | Lock the native reference | Existing corpus and PG archive | Normalize the 94 entries to paths relative to the biology-problems checkout, preserve their order, and default the runner to the existing sibling checkout. Pin PG 2.21 at `726ff42840f968a1d6dfcc270c23c297e1d963f4`. Run it directly from Perl using a scratch directory for generated images. Save a report with the engine revision, source hashes, seed, render output, and answer results. Require 94 usable renders. |
| M2 | Build Perl/Wasm without containers | M1 engine pin | Turn the probe's ZeroPerl recipe into an executable host build for macOS arm64 and Linux x86-64. Fetch checksummed WASI SDK 27 and Binaryen 124 into a workspace cache. Adapt the upstream build scripts' host paths and GNU tool invocations while preserving `/zeroperl` as the guest path. Build the existing XS modules and verify that a clean build starts PG and renders the radio smoke fixture. |
| M3 | Restore HTML encoding | M2 | Statically link the upstream `HTML::Parser` XS implementation that supplies `HTML::Entities`. Compare rendered text and answer fields for the 14 fixtures that previously failed at `encode_entities`. |
| M4 | Restore generated graphs | M2 | Build `libpng`, `libgd`, and Perl `GD` for WASI, using the existing WASI zlib. Return PG-generated PNG bytes from the guest filesystem and display them in the preview. Compare the nine previously blocked plots against native output by dimensions and decoded image content. |
| M5 | Resolve the three Wasm traps | M2 | Reproduce `list_all_macros`, `ordering_entropy`, and `titration_buffer_graph_tool` individually and in a repeated corpus run. Capture the first failing guest operation. Fix the demonstrated runtime, dependency, or filesystem cause and require all three to complete in both runs. Keep runtime bytes available so timeout recovery can start a fresh worker offline. |
| M6 | Build the editor shell | None | Implement desktop split panes, a stacked narrow layout, a code editor, local `.pg` and `.pgml` opening, companion image selection, and download of the edited source. Keep Render, seed, new seed, Instructor, and Show hints. A browser test opens a file, edits it, and verifies the downloaded bytes. |
| M7 | Wire rendering and answer forms | M2, M6 | Send source, seed, options, and ordered form name/value pairs to the worker. Return PG body, headers, graphics, scores, previews, feedback, and diagnostics. Preserve repeated answer fields. Display the output in an opaque-origin sandbox and use a dedicated message channel for answer collection. Verify that an edited problem renders, an invalid edit leaves the draft usable, and Preview and Submit match native. |
| M8 | Bundle math and problem widgets | M7 | Preload MathJax, the PG assets used by GraphTool and draggable ordering, and the reviewed scripts used by the enzyme simulation. Use a fresh render document for each preview so widget state from a previous render is discarded. Exercise typeset math, Run/Pause/Reset, graph input, and reordering offline. |
| M9 | Bundle RDKit | M7 | Pin the official RDKit JS/Wasm pair. Replace the known CDN script reference in the rendered preview and initialize RDKit with preloaded Wasm bytes. Verify a nonempty molecular drawing in each of the ten affected problems offline. |
| M10 | Bundle JSmol and lysozyme | M7 | Pin the official HTML5 JSmol distribution and `2LYZ`. Serve JSmol's class and model lookups from a preloaded in-memory asset map. Verify the model loads and rotates and that every authored scene is reachable offline. Trim the asset set only after the same checks pass with the smaller package. |
| M11 | Prove corpus parity | M1, M3-M10 | Run all 94 through the built editor with networking disabled after Ready. Generate the per-file parity report and have an independent agent rerun it and inspect the mismatches, browser logs, and widget assertions. Require all 94 to pass. |
| M12 | Remove legacy content and verify delivery | M11 | Delete Mojolicious, container and Kubernetes files, OPL browser and index, server templates and config, server-only tooling, old gallery captures, and duplicate inventories. Verify the clean static build, artifact contents, and source footprint. Have an independent agent rebuild and rerun the acceptance commands from a source copy without `.git`. |

**Parallel-plan ready.** Yes. Start M1 and M6 together. After M2, dispatch the encoding,
graphics, and trap work separately, with the manager integrating shared build changes.
After M7, assign separate ownership for core widgets, RDKit, and JSmol. M11 and M12 close
integration and delivery in order.

## Test and verification strategy

- **Native answer inputs.** Generate correct cases from native answer metadata where it supplies
  submission values. Test candidate incorrect choices or values against native PG and require a
  lower score. For custom graders and widgets, subagents derive the remaining test inputs from
  the supplied source and produce them through the real browser controls. Save those recipes in
  test-only code. The runner fails on any gradable fixture with a missing answer case.
- **Full comparison.** At seed 1234, compare visible content, choice order, graphics, and answer
  fields for all 94. Compare preview and correct and incorrect submissions for every gradable
  fixture, plus partial credit where supported. Use a second fixed seed for the randomized
  interactive cases. Compare the macro-list and other non-gradable examples on their intended
  output.
- **Offline and isolation.** Preload the runtime and required widget assets before Ready. Then
  disable networking and fail on attempted HTTP requests. Keep executable preview scripts limited
  to the reviewed corpus widgets and bundled libraries. Verify that preview content cannot access
  or navigate the editor. Exercise a malformed problem, offline worker recovery, and consecutive
  renders of different widgets.
- **Routine checks.** Retain a compact Playwright suite for local file round trips, offline
  answers, a generated plot, and an interactive widget. Use the full corpus runner for release
  acceptance. Check keyboard access and desktop and narrow layouts with browser assertions and
  agent-reviewed captures. Record Firefox and WebKit smoke results separately from Chromium
  acceptance.

## Risk register

| Trigger | Owner and response |
| --- | --- |
| A fixture differs from native PG | Runtime owner reproduces the exact input and fixes the dependency, adapter, or environment. The corpus report keeps the failure visible until it passes. |
| A widget requests a resource after Ready | Widget owner adds the verified asset to its local package and reruns the offline interaction. |
| Cleanup breaks a build input | Build owner extracts the specific dependency the Pages app uses and reruns the clean build before deleting the old path. |

## Rollout and release checklist

- [x] Prepare pinned runtime assets and build `dist/` using one root npm manifest and lockfile.
  Resolve project paths from the build script so the commands run without `.git`.
- [x] Verify `dist/` under a project subpath and check that it contains the site and applicable
  notices. Keep the problem bank, native captures, build caches, and server content outside the
  artifact.
- [x] Verify the Pages workflow configuration locally and run its build command. Local artifact
  acceptance completes delivery.
- [x] Compare maintained source size and file count against the recorded Podman baseline of
  **188 files and 2.56 MB**. Report startup transfer and full artifact sizes separately.

## Documentation close-out requirements

Keep the Pages README, changelog, and the recorded OPL image scan. Document the commands and link
the final acceptance report. The manager closes the plan after the independent clean-build and
corpus reruns pass. Record work and review evidence in
[pages_renderer_execution.md](../active_plans/reports/pages_renderer_execution.md).
