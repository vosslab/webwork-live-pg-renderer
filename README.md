# WeBWorK Live PG Renderer

Create and check WeBWorK PG and PGML questions in a browser, with a live student preview and
headless GitHub Pages linting for people and agents.

> **[Open the live editor on GitHub Pages](https://vosslab.github.io/webwork-live-pg-renderer/)**

## From source to student view

The microscopy example asks students to use a scale bar to calculate a cell's actual width.
The seed sets the cell measurement shown to the student. The answer checker uses that same
measurement to grade the response.

<!-- screenshots:begin (managed by screenshot-docs) -->
![Microscopy problem source beside the student preview, where 60 micrometers scores 100%](docs/screenshots/renderer_editor.webp)
<!-- screenshots:end -->

The default build uses [PG 2.17+](https://github.com/openwebwork/pg/commit/a29b85f259fac1924688a2a6f8b80b9715c4bc55)
as a baseline for LibreTexts ADAPT. Check the finished problem in your course too, since its
settings and supported macros can differ.

## Headless lint for agents

Agents can lint a local `.pg` or `.pgml` file against the hosted renderer. The
command loads the GitHub Pages runtime, takes Chromium offline, and only then
opens the local source file. It needs Node.js 26, Chromium, and `jq`, with no
local server or Podman runtime.

```bash
npm ci --no-audit
npx playwright install chromium
node tools/render_pg.mjs -i src/examples/multiple_choice.pgml -s 1234 > result.json &&
  jq -e '.flags.error_flag == 0 and (.debug.pg_warn | length == 0)' result.json > /dev/null
```

This example succeeds when PG renders without warnings. Replace the example path
with your own problem. Read
[docs/HOW_TO_LINT.md](docs/HOW_TO_LINT.md) for the JSON fields, PG-error
handling, and an instructor-view render.

## Quick start

1. Open the live editor and wait for **Ready**. No WeBWorK account is needed. You can keep
   the tab open and continue working offline after the editor loads.
2. Leave **Seed** at `1234` and select **Render**. The bundled
   [multiple_choice.pgml](src/examples/multiple_choice.pgml) question asks for a favorite color.
3. Select **Blue** and click **Preview Answers** to see how the answer is interpreted. Click
   **Submit Answers** to check the score. Blue earns **100%**. Render again and submit **Red**
   to see an incorrect answer score **0%**.
4. Change the prompt from `My favorite color is` to `Which color is the sky on a clear day?`.
   Select **Render** again with the same seed. The wording updates and the choices stay in order.

## Try a randomized question

Download [docs/examples/microscope_scale.pg](docs/examples/microscope_scale.pg), select
**Open problem**, and render it at seed `1234`. The cell measures 30 mm on the print, so
submit `60` micrometers. Set the seed to `4321` and render again. The cell now measures
25 mm on the print. Calculate and submit the new width using the same scale bar.

## Test your own questions

- Pick an answer type from **Examples** and select **Load example** to start from a template.
- Open a `.pg` or `.pgml` file, or paste your source into the editor. Use **Add images** for
  local images referenced by the problem.
- Record the seed when a variant has a problem. Keep it while fixing the wording or grading,
  then select **New seed** (the dice button) to test another variant.
- Submit a correct answer and a common wrong answer to see the feedback students receive.
  Use **Show hints** to proofread hints and **Instructor** to review the instructor view.
- Select **Save** to download your edited source file.

## Guides and feedback

- New to PGML? Start with [Edit Your First Problem in the ADAPT WeBWorK Handbook](https://chem.libretexts.org/Courses/Remixer_University/The_ADAPT_WeBWorK_Handbook/01:_Introduction/1.06:_Quickstart_-_Edit_Your_First_Problem).
- Find more editor workflows and local setup in [docs/USAGE.md](docs/USAGE.md).
- Lint PG and PGML against the hosted renderer. [docs/HOW_TO_LINT.md](docs/HOW_TO_LINT.md)
- If a problem renders or grades unexpectedly, report the seed and what you expected in
  [GitHub Issues](https://github.com/vosslab/webwork-live-pg-renderer/issues).

This browser edition builds on the [server-based WeBWorK PG Renderer](https://github.com/vosslab/webwork-pg-renderer),
the [upstream renderer](https://github.com/openwebwork/renderer), and [WeBWorK PG](https://github.com/openwebwork/pg).
See [LICENSE.GPL-3.0](LICENSE.GPL-3.0) and [docs/AUTHORS.md](docs/AUTHORS.md).
