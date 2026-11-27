# How to lint PG and PGML

Use the hosted GitHub Pages renderer to check a local WeBWorK problem and get
JSON diagnostics. The browser loads the editor and its PG runtime, then goes
offline before it opens the source file. No local web server or Podman runtime
is needed.

## Set up the client

With Node.js 26 and `jq` available, install the dependencies and Chromium from
the repository root.

```bash
npm ci --no-audit
npx playwright install chromium
```

The command uses the [GitHub Pages editor](https://vosslab.github.io/webwork-live-pg-renderer/).
It accepts a local `.pg` or `.pgml` file up to 2 MiB.

## Render and read diagnostics

```bash
node tools/render_pg.mjs -i problem.pgml -s 1234 > result.json
jq '{status, seed: .input.seed, pg: .engine.pgRelease, warnings: .debug.pg_warn, errors}' result.json
```

The seed defaults to `1234`. Use `--instructor` to include correct-answer data.
The report identifies its JSON format with `schemaVersion: 1`.

1. Check `flags.error_flag`. A value of `1` means PG rejected the problem.
   Read `errors` for diagnostic text and line numbers when PG supplies them.
2. Review `debug.pg_warn` even when the flag is `0`. Fix issues and rerun with
   the same seed to reproduce the same variant.
3. Check the result in the browser preview for layout, widgets, and grading.
   `renderedHTML` contains the problem body fragment on success and is
   `null` on PG rejection. Header fragments and assets have separate fields.

The CLI exits successfully when it can return a result, including when PG
rejects the source. A CLI setup failure exits nonzero and writes to stderr.
To fail a shell step for either a PG rejection or a warning, use this command.

```bash
node tools/render_pg.mjs -i problem.pgml -s 1234 > result.json &&
  jq -e '.flags.error_flag == 0 and (.debug.pg_warn | length == 0)' result.json > /dev/null
```
