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

Agents can run the same workflow from a checkout with Node.js and Chromium. Set up
the client once from the repository root.

```bash
npm ci --no-audit
npx playwright install chromium
```

To render a local file and inspect its diagnostics with `jq`, run:

```bash
node tools/render_pg.mjs -i problem.pg -s 1234 > result.json
jq '.flags.error_flag, .debug.pg_warn, .errors' result.json
```

The command loads the [published editor](https://vosslab.github.io/webwork-live-pg-renderer/)
and takes Chromium offline before opening the file. Use `--base-url` with a loopback
URL such as `http://127.0.0.1:8000/pg-renderer/` to test a locally served build. The default
seed is `1234`. Pass `--instructor` for the instructor view, including correct-answer data.

The command prints one JSON object and exits successfully when PG completes the attempt.
Check `flags.error_flag` for a PG rejection. Invalid input, a failed startup, or a missing
or incompatible JSON export produces a nonzero exit and a message on stderr.

Schema version `1` keeps the original lint workflow's `flags.error_flag` and
`debug.pg_warn` fields. The `errors` array carries the PG diagnostic text. On success,
`renderedHTML` is the PG body fragment, with header fragments and image data in
separate fields. On PG rejection, `renderedHTML` is `null`. Use the editor preview to
review layout and interactive widgets.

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
