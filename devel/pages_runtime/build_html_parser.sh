#!/bin/sh
set -eu

version=3.87
work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT
cd "$work_dir"
url="https://cpan.metacpan.org/authors/id/O/OA/OALDERS/HTML-Parser-$version.tar.gz"
curl --retry 3 --proto '=https' --proto-redir '=https' -fsSLo html-parser.tar.gz "$url"
printf '%s  %s\n' 04342b30b3b1675041b28cfecb693a3d3a0c051587cc40b746a7f9a72a7e3b8a html-parser.tar.gz |
    shasum -a 256 -c -
tar -xzf html-parser.tar.gz --strip-components=1

perl -MExtUtils::ParseXS -e 'ExtUtils::ParseXS::process_file(filename => "Parser.xs", output => "Parser.c")'
# Parser.xs includes hparser.c and util.c in the generated C file.
"$WASI_SDK_PATH/bin/clang" --target=wasm32-wasi -O3 -flto -DNO_MATHOMS -D_WASI_EMULATED_SIGNAL \
    -DMARKED_SECTION "-DVERSION=\"$version\"" "-DXS_VERSION=\"$version\"" \
    -I"$WASM_DIR" -I"$REPO_DIR/stubs" -c Parser.c -o Parser.o

archive="$WASM_DIR/lib/auto/HTML/Parser/Parser.a"
modules="$PREFIX/lib/$PERL_VERSION/HTML"
mkdir -p "$(dirname "$archive")" "$modules"
"$WASI_SDK_PATH/bin/llvm-ar" crs "$archive" Parser.o
# PG uses HTML::Parser and HTML::Entities, which load the same XS archive.
cp lib/HTML/Parser.pm lib/HTML/Entities.pm "$modules/"
cp LICENSE "$modules/Parser.LICENSE"
