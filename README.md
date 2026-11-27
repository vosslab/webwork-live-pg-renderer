# WeBWorK PG Renderer and Editor

Write and test WeBWorK problems in your browser. Edit PG or PGML beside its preview, reuse a seed to reproduce a variant, and check student answers with the PG engine running locally in WebAssembly.

The default `libretexts-adapt` build uses the original
[PG 2.17+ revision](https://github.com/openwebwork/pg/tree/a29b85f259fac1924688a2a6f8b80b9715c4bc55)
for authoring problems intended for LibreTexts ADAPT.

## Try the bundled problem

The editor opens with [MultipleChoiceRadio.pg](MultipleChoiceRadio.pg). At seed `1234`,
render the problem, select **Blue**, then preview and submit the answer. Change the
prompt in the editor and render again with the same seed to check your wording.

<!-- screenshots:begin (managed by screenshot-docs) -->
<!-- screenshots:end -->

## Quick start

With [the local build tools](docs/USAGE.md#run-the-editor-locally) installed, run
the following from this directory.

```bash
npm ci --no-audit
npm run prepare:pages
PORT=8000 ./run_web_server.sh
```

Open the [local editor](http://127.0.0.1:8000/pg-renderer/) in Chromium. Wait for
**Ready**, then try the bundled problem. Keep the tab open to edit, preview, and
check answers offline.

## Work with your own files

- Use **Open problem** to pick a local `.pg` or `.pgml` file. Select its companion images when needed.
- Keep the same seed while editing a variant. Generate a new seed when you are ready to check another.
- Use **Instructor** and **Show hints** to review different presentations of the problem.
- Save the edited source as a download and keep your original file separately.

## Documentation

- [docs/USAGE.md](docs/USAGE.md) covers authoring, local setup, and corpus checks.
- [docs/CODE_ARCHITECTURE.md](docs/CODE_ARCHITECTURE.md) explains how PG and interactive assets run offline.
- [docs/FILE_STRUCTURE.md](docs/FILE_STRUCTURE.md) maps app sources and generated files.
- [docs/archive/pages_renderer.md](docs/archive/pages_renderer.md) records the completed Pages migration plan.
- [docs/active_plans/reports/pages_renderer_execution.md](docs/active_plans/reports/pages_renderer_execution.md) records acceptance results.

This project builds on the [upstream WeBWorK renderer](https://github.com/openwebwork/renderer)
and [WeBWorK PG](https://github.com/openwebwork/pg). See [LICENSE.GPL-3.0](LICENSE.GPL-3.0) and
[docs/AUTHORS.md](docs/AUTHORS.md).
