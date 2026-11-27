# Code architecture

## Overview

The renderer is a static browser app. A Web Worker runs Perl compiled to WebAssembly.
Each build ships one upstream PG revision and its widget assets. The default
`libretexts-adapt` profile uses [PG 2.17+](https://github.com/openwebwork/pg/tree/a29b85f259fac1924688a2a6f8b80b9715c4bc55).
The `pg-2.21` profile uses [PG 2.21](https://github.com/openwebwork/pg/tree/726ff42840f968a1d6dfcc270c23c297e1d963f4).
Both profiles use the same editor, Perl/Wasm toolchain, fonts, and offline math renderer.

## Runtime and preview

1. The editor reads a local problem and any companion images. A render request carries the
   source, filename, seed, display options, and ordered answer values.
2. The worker runs the original PG engine in its virtual filesystem. It returns the body,
   headers, generated graphics, answer results, and diagnostics.
3. The app presents the result inside an opaque-origin sandboxed iframe. A dedicated
   message channel carries form actions and preserves repeat values for controls such as
   checkboxes. Each render gets a fresh preview document.
4. At startup the app loads the runtime and the bundled assets it needs for offline use.
   The preview supplies reviewed interactive scripts with local copies of their dependencies.

## Corpus verification

The native reference runs the selected PG revision against the 94 entries in
[bpw_problems.txt](../tests/fixtures/bpw_problems.txt). The browser checks compare the rendered content,
answer fields, and grading results with networking disabled after startup. Widget tests
exercise author interactions in the preview. See [USAGE.md](USAGE.md) to run the checks.

## Offline asset scope

The release corpus includes problems that reference RDKit and one lysozyme problem that
uses JSmol and the `2LYZ` model. The preview resolves those resources from the static
bundle. Companion problem images can be selected with the local source.

An earlier source scan covered 40,541 `.pg` files in the curated Open Problem Library
at the pinned upstream revision. No literal HTTP or HTTPS URLs were passed directly to
`image()` or used as an HTML `<img src>`. A search for URLs with common image extensions
found three old GeoGebra loading images and one link to a problem card. The scan can
miss URLs assembled at runtime. [OPL revision ce28ce8], [GeoGebra example],
[problem card example], [WeBWorK image documentation]

[OPL revision ce28ce8]: https://github.com/openwebwork/webwork-open-problem-library/tree/ce28ce8bc62c9cadb8622ce40f8a7716ab7a6004/OpenProblemLibrary
[GeoGebra example]: https://github.com/openwebwork/webwork-open-problem-library/blob/ce28ce8bc62c9cadb8622ce40f8a7716ab7a6004/OpenProblemLibrary/FortLewis/Calc2/8-7-Distribution-functions/HGM5-08-07-17/HGM5-08-07-17.pg
[problem card example]: https://github.com/openwebwork/webwork-open-problem-library/blob/ce28ce8bc62c9cadb8622ce40f8a7716ab7a6004/OpenProblemLibrary/Utah/College_Algebra/set3_Polynomial_and_Rational_Functions/1050s3p29.pg
[WeBWorK image documentation]: https://wiki.openwebwork.org/wiki/Image
