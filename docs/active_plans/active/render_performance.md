# Plan: Measure renderer performance

> **Implemented and verified on November 27, 2026.**

## Goal and context

Give maintainers a repeatable way to see whether the editor starts and renders quickly enough
for instructors who edit and rerender problems. A three-run loopback pilot on one Mac with
headless Chromium and PG 2.17+ reached **Ready** in 306-365 ms. The first multiple-choice
preview took 146-159 ms and the repeat took 56-59 ms. A separate fresh-browser run against
GitHub Pages reached **Ready** in 1.20 s. These observations establish useful measurement
boundaries. The first suite run will establish a baseline under documented conditions.

## Design philosophy

Measure the wait users experience through the existing Playwright workflow. Use a fixed
set of routine and stress cases with one serial command.

## Scope

| Measurement | Boundary |
| --- | --- |
| Cold startup | Navigation start to **Ready** in a fresh browser context, including asset download and runtime initialization. Record first contentful paint separately as a startup feedback proxy. |
| Render feedback | Actual **Render** click to the first paint opportunity after **Rendering...** becomes visible or the completed preview appears. |
| First and repeat preview | **Render** click to promotion of the new preview, followed by a paint opportunity. Confirm the expected content and controls. |
| Stress content readiness | **Render** click to the case's required graphics or initialized widget in the new preview, followed by a paint opportunity. Report alongside preview completion because some widgets initialize after the frame appears. |

Use browser timestamps and observe the renderer's existing state changes so Playwright polling
does not inflate the result. Treat the next paint opportunity as a lab proxy. Standard INP ends
at the next paint after input and can miss a preview that arrives later from the PG worker and
sandboxed frame.

### Routine fixtures

| Case | Coverage and readiness |
| --- | --- |
| Bundled multiple-choice PGML | Routine text and radio-button preview. |
| Generated plot and ordering smoke fixture | PG-generated image and ordering widget. Confirm a decoded plot and an enabled ordering control. |

### Corpus stress fixtures

The twelve cases exercise different rendering paths. Source length helps identify candidates,
while the rendering behavior determines the coverage. The 1,003-line enzyme simulation
exercises a drawn canvas and interactive controls. The 227-line lysozyme problem exercises
3D model initialization.

| Case | Coverage and readiness |
| --- | --- |
| `enzyme_simulation.pgml` | Corpus stress case for an initialized canvas simulation. Check that the initial canvas is drawn and **Run** is enabled. Run, pause, and reset through the existing corpus helper outside the timed interval to verify controls work. |
| `lysozyme_jsmol_representation.pgml` | Corpus stress case for 3D widget initialization. Use the existing visible JSmol canvas and bundled model atom-count check as the readiness condition. |
| `rdkit_working_in_webwork.pgml` | Corpus stress case for the separate RDKit Wasm runtime. Use the existing canvas pixel check to confirm that a molecule has been drawn. |
| `convert_Fischer_to_Haworth.pgml` | Named sugar anomer and several generated SVG structures. At seed `1234`, confirm six diagrams and five answer choices. |
| `titration_buffer_graph_tool.pg` | Interactive JSXGraph board and point control. Use the existing GraphTool checks for initialization and interaction. |
| `ordering_entropy.pg` | Draggable ordering widget. Verify that the starting items and destination are available. |
| `_test_membrane_svg_v3_round2.pgml` | Many inline SVG diagrams in one preview. Check the expected diagram count. |
| `allosteric_oxygen_binding.pgml` | Multiple generated plots in a multipart problem. Confirm their images decode. |
| `chemical_group_pka_forms.pgml` | Styled two-column answer layout with compound labels. Confirm both sets of choices. |
| `two_dimensional_gel_spots.pgml` | Simulated gel and reference table. Confirm both rendered grids and the answer control. |
| `alanine_protonation_states.pg` | Multiple RDKit drawings linked to answer state. Confirm the drawings and check state synchronization outside the timing interval. |
| `michaelis_menten_table_inhibition.pgml` | Generated data table, math notation, and mixed answer controls. Confirm the table, typeset content, and fields. |

Resolve the stress files from [bpw_problems.txt](../../../tests/fixtures/bpw_problems.txt)
using the existing biology-problems checkout convention. Check that all twelve files are
available before timing. Report the source revision and file hashes for comparable runs.
Use Chromium, seed `1234`, and default-profile `dist/` over
loopback. Go offline at **Ready**. Measure routine cases in five fresh sessions, with the
first and two repeat renders in each. For the stress set, use three fresh sessions with the
cases in fixed order and one repeat per case. Treat the first render of each problem as its
first use in that session. Report individual samples, median, and slowest run for each case,
with renderer revision, PG profile, browser version, and host details.

Use **100 ms** for render acknowledgment and **1 s** for routine preview completion as
initial usability targets. Review waits approaching **10 s** for progress feedback and a
recovery path. Report cold startup independently. These thresholds guide investigation, while
the suite fails for a broken workflow or missing output. Consider a blocking regression budget
only after repeated runs on the same reference machine establish normal variance and a rerun
procedure. [MDN performance timings](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_long_is_too_long) and [Nielsen Norman Group response times](https://www.nngroup.com/articles/response-times-3-important-limits/).

## File scope

| File or directory | Intended change | Canonical source, for generated output |
| --- | --- | --- |
| `tests/playwright/`, Playwright config | Add one separately invoked benchmark using the existing runner, helpers, and static server. | Shipped `dist/`, routine fixtures, and the corpus sources. |
| `tests/fixtures/`, `tests/playwright/smoke.spec.ts` | Share the generated-plot and ordering fixture with the smoke test. | Existing smoke problem source. |
| `docs/USAGE.md`, `docs/CHANGELOG.md` | Document the command, measurement boundaries, and how to compare reports. | Benchmark method and output. |

## Milestones

| M | Title | Summary | Goal |
| --- | --- | --- | --- |
| 1 | Capture repeatable timings | Reuse current **Ready**, preview, and widget checks. Add test-only timing and write a JSON report under the ignored test output. Verify each sample corresponds to the expected new preview and each required asset or widget initializes offline. | One command produces timings and detects incomplete previews. |
| 2 | Establish the baseline | Run twice on one reference machine. Confirm that a deliberately delayed render increases completion time while feedback can remain prompt. Record a separate hosted startup spot check. | Show what varies, document the first baseline, and keep ordinary smoke-test runs fast. |

## First baseline

Both loopback runs used an Apple M4 Max with 36 GiB RAM, macOS 27.2.1, and Playwright's
headless Chromium 159.0.8154.6 in single-process mode. The renderer build came from
`c7718f1` with local benchmark changes, PG 2.17+ (`libretexts-adapt`), and teaching
corpus revision `e2b023e`. Each report contains 13 startup and 102 render samples at
seed 1234. The [usage guide](../../USAGE.md#measure-renderer-performance) gives the command.

| Measurement | Run 1 | Run 2 |
| --- | ---: | ---: |
| First contentful paint, median | 20 ms | 20 ms |
| Time to Ready, median (slowest) | 313 ms (346 ms) | 342 ms (356 ms) |
| Multiple choice preview, first / repeat median | 152 / 66 ms | 162 / 68 ms |
| Generated plot and ordering preview, first / repeat median | 217 / 114 ms | 221 / 115 ms |
| Enzyme simulation content, first median | 199 ms | 200 ms |
| Feedback, slowest | 24 ms | 23 ms |
| Stress content, slowest (JSmol in both runs) | 1,503 ms | 1,611 ms |

All fixtures rendered offline and both runs stayed within the advisory targets.
A temporary probe delayed a warmed multiple-choice render request by 500 ms. Preview
completion rose from 66 ms to 569 ms while feedback took 22 ms and 17 ms, respectively.
A forced plot decode failure also caused the readiness check to fail.

The separate hosted spot check, at 22:12 UTC on November 27, reached first contentful
paint in 224 ms and Ready in 1.16 s on the same Chromium and PG release. This measures
one fresh browser context against the live network and CDN.
[Hosted editor](https://vosslab.github.io/webwork-live-pg-renderer/)

*Plan created with `vosslab-skills:medium-plan-drafter`.*
