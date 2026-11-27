# Usage guide for instructors

Open a WeBWorK problem, edit it beside the rendered student view, and check answers
before using the problem in a course.

## Run the editor locally

The local build targets macOS arm64 and Linux x86-64. It uses Node.js 26, Bash,
Clang, GNU Make, CMake, Perl with `ExtUtils::ParseXS`, Python 3, `curl`, `patch`, `tar`,
and `shasum`. On macOS, install the Xcode Command Line Tools for Clang and Make.
The preparation command downloads the pinned WASI SDK and Binaryen automatically.

From the project directory, install the npm dependencies and prepare the runtime.

```bash
npm ci --no-audit
npm run prepare:pages
PORT=8000 ./run_web_server.sh
```

Open the [local editor](http://127.0.0.1:8000/pg-renderer/) in Chromium and wait for
**Ready**. The browser downloads the static assets at startup and keeps them
available in the open tab for offline editing and answer checking. Press
**Ctrl+C** in the terminal to stop the local server.

For the standalone site, run `./build_github_pages.sh` after preparing the assets.
It writes the complete Pages artifact to `dist/`.

## Choose a PG release

`libretexts-adapt` is the default. It uses the pinned upstream PG 2.17+ revision
for testing problems meant for ADAPT. An ADAPT course can still have its own server
configuration and macro restrictions. PG 2.17+ lacks `DropDown` and `CheckboxList`
at this revision. Use `PopUp` and `RadioButtons` when authoring for that baseline.
[ADAPT macro reference](https://chem.libretexts.org/Courses/Remixer_University/The_ADAPT_WeBWorK_Handbook/02:_Problem_Generation_(PG)/2.05:_Common_PG_Macros)

To build and serve PG 2.21 locally, select the same profile on both commands.

```bash
PG_PROFILE=pg-2.21 npm run prepare:pages
PG_PROFILE=pg-2.21 PORT=8000 ./run_web_server.sh
```

GitHub Pages deploys `libretexts-adapt` on pushes to `main`. To deploy PG 2.21,
select it under **Run workflow** in the [Pages workflow](../.github/workflows/deploy-pages.yml).
The next push to `main` deploys `libretexts-adapt` again.

The browser preserves the pinned engine's grading behavior. On PG 2.17+, the
corpus GraphTool and ordering examples accept pointer input in the preview.
Native PG 2.17 rejects the tested answer strings because they contain punctuation
that its answer filter disallows. The browser shows the same feedback.

## Edit and check a problem

When the editor and preview are side by side, drag the center divider to change
their widths. Use its arrow buttons or focus the divider and press Left or
Right. Press Enter on the divider to return to equal widths.

1. Select **Open problem** to pick a local `.pg` or `.pgml` file, or start with the
   bundled example. Use **Add images** to select companion files referenced in the source.
2. Set **Seed** and select **Render**. Keep the seed fixed when correcting a specific variant.
3. Enter an answer in the preview. Preview it to see its interpretation, or submit
   it to check the score and feedback.
4. Use **Instructor** and **Show hints** to review the presentation. Use a new
   seed to check a different randomized variant.
5. Select **Save** to download the editor contents. Keep the images alongside the source
   so you can select them again in another session.

If a render fails, read the diagnostics, correct the source, and render again with
the same seed.

## Load a bundled example

Choose an item from **Examples** and select **Load example**. Then select **Render**.
You can edit and save each example just like a local file. The examples are available
offline after the editor loads and work with both PG profiles.

Every example uses PGML for the prompt, inline graders, and solution. The two MA
examples use the ADAPT handbook's Yes/No pattern, with a separate score for each
statement on both PG profiles.

When adapting an example, fill in the author, institution, and date in its OPL
header. The bundled examples use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

| Example | What to try |
| --- | --- |
| MC | Choose one radio option. |
| MA | Mark each statement Yes or No. |
| MATCH | Choose a match for each row. |
| ORDER | Give each item a different rank. |
| FIB | Type a word into a blank. |
| NUMERIC | Enter a number within the stated tolerance. |
| MC + NUMERIC | Choose a radio option and enter a number. |
| MA + MATCH | Mark each statement Yes or No and complete the matching rows. |

## Get a JSON result

Select **Download last result JSON** after a render, answer check, or PG diagnostic.
The result records the filename, seed, action, and engine release for that attempt.
After changing the source or settings, render again to capture the new version.

For headless rendering and machine-readable lint diagnostics, see
[HOW_TO_LINT.md](HOW_TO_LINT.md).

## Measure renderer performance

Install the Playwright Chromium browser with `npm run setup:playwright`. Prepare the
default PG profile as described above and make the biology-problems checkout available
as for the corpus checks below. Run the benchmark on an otherwise idle machine.

```bash
PG_PERFORMANCE=1 ./run_playwright_tests.sh --build performance.spec.ts
```

The benchmark checks 14 cases at seed 1234. Each routine case runs in five fresh
Chromium sessions with two repeat renders per session. The 12 corpus cases run in
fixed order in three fresh sessions with one repeat per case. Each session loads
`dist/` over loopback and switches offline after **Ready**.

- **Startup** records navigation to **Ready** and first contentful paint separately.
- **Feedback** records the time from the **Render** click to the first paint
  opportunity with progress visible or the new preview available.
- **Preview** records the paint opportunity after the new iframe replaces the
  previous preview. **Content** also waits for the fixture's required controls,
  drawings, or initialized widget.

The paint opportunities are laboratory timing proxies. The JSON report includes
raw samples, medians, slowest runs, source revisions and fixture hashes, and
browser and host details. Save `test-results/render-performance.json` before
starting another Playwright command. Compare the matching first and repeat groups
on the same machine with the same profile, fixture revisions, Chromium version,
and launch settings.

Review feedback over 100 ms, routine previews over 1 second, and content waits of
10 seconds or more. Repeat a slow run under the same conditions. If it recurs,
use the feedback, preview, and content measurements to locate the wait and check
what progress or recovery the editor offers. The command fails when a required
preview or interaction breaks. Timing advisories appear in the report.
[MDN performance timings](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_long_is_too_long)
and [Nielsen Norman Group response times](https://www.nngroup.com/articles/response-times-3-important-limits/).

## Run the corpus checks

Install Chromium with `npx playwright install chromium` before the first browser test.
Run the smoke test against `dist/` to check the bundled problem.

```bash
npm run test:playwright -- smoke.spec.ts
```

The renderer uses [bpw_problems.txt](../tests/fixtures/bpw_problems.txt) as its release corpus.
The fixtures live in the biology-problems checkout at
`../PROBLEMS/biology-problems` by default. Set `BIOLOGY_PROBLEMS_ROOT` if your
checkout lives elsewhere.

```bash
bash tests/native/run.sh
PG_CORPUS=1 npm run test:playwright -- corpus.spec.ts
```

To check the same corpus at seed 4321, write a separate native report and point the browser
run at it.

```bash
PG_SEED=4321 bash tests/native/run.sh .cache/pg-pages/native-reference-libretexts-adapt-4321.json
PG_CORPUS=1 PG_NATIVE_REPORT=.cache/pg-pages/native-reference-libretexts-adapt-4321.json \
  npm run test:playwright -- corpus.spec.ts
```

The native pass records PG output and answer results in
`.cache/pg-pages/native-reference-libretexts-adapt.json` by default. The browser pass
uses the built site, disables networking after startup, and writes a report named for
the profile and seed under `.cache/pg-pages/`. To check a PG 2.21 build, set
`PG_PROFILE=pg-2.21` on both test commands. See [CODE_ARCHITECTURE.md](CODE_ARCHITECTURE.md)
for the runtime and preview boundaries.

[archive/pages_renderer.md](archive/pages_renderer.md) defines the
release checks. [active_plans/reports/pages_renderer_execution.md](active_plans/reports/pages_renderer_execution.md)
records the results.
