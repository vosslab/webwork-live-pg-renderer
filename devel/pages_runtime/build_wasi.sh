#!/usr/bin/env bash
set -Eeuo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root_dir=$(cd "$script_dir/../.." && pwd)
output=${1:-$root_dir/.cache/pg-pages/runtime/zeroperl.wasm}
cache="$root_dir/.cache/pg-pages/wasi-downloads"
mkdir -p "$cache" "$(dirname "$output")"
output="$(cd "$(dirname "$output")" && pwd)/$(basename "$output")"

work_dir=$(mktemp -d)
trap 'printf "Perl/Wasm build failed in %s at line %s: %s\n" "${BASH_SOURCE[0]##*/}" "$LINENO" "$BASH_COMMAND" >&2' ERR
trap 'if [[ $? == 0 ]]; then rm -rf -- "$work_dir"; else echo "Build files kept at $work_dir" >&2; fi' EXIT

# shellcheck source=devel/pages_runtime/prepare_wasi_toolchain.sh
source "$script_dir/prepare_wasi_toolchain.sh"
bash "$script_dir/adapt_zeroperl.sh"
wasi_sdk_notices > "$work_dir/wasi-sdk-licenses.txt"

printf 'Building Perl/Wasm in %s\n' "$work_dir"
sh "$REPO_DIR/pipeline/build-wasi-libs.sh"
if [[ ! -f "$NATIVE_DIR/.ready" || ! -x "$NATIVE_DIR/miniperl" || ! -x "$NATIVE_DIR/generate_uudmap" ]]; then
	rm -rf -- "$NATIVE_DIR"
	mkdir -p "$NATIVE_DIR"
	tar -xzf "$PG_PERL_ARCHIVE" --strip-components=1 -C "$NATIVE_DIR"
	(
		cd "$NATIVE_DIR"
		sh ./Configure -sde -Dcc=clang -Dman1dir=none -Dman3dir=none -Dprefix="$NATIVE_DIR/prefix"
		make -j"$NPROC" miniperl generate_uudmap
		touch .ready
	)
fi
mkdir -p "$REPO_DIR/gen"
mv "$BINARYEN_DIR/bin/wasm-opt" "$BINARYEN_DIR/bin/wasm-opt-real"
cp "$REPO_DIR/tools/wasm-opt" "$BINARYEN_DIR/bin/wasm-opt"
chmod +x "$BINARYEN_DIR/bin/wasm-opt"
# Use the SDK zlib for both Compress::Raw::Zlib and the GD/libpng extension.
BUILD_ZLIB=False ZLIB_INCLUDE="$WASI_SDK_PATH/share/wasi-sysroot/include" \
	ZLIB_LIB="$WASI_SDK_PATH/share/wasi-sysroot/lib/wasm32-wasi" sh "$REPO_DIR/pipeline/build-wasi-perl.sh"
mv "$BINARYEN_DIR/bin/wasm-opt-real" "$BINARYEN_DIR/bin/wasm-opt"

sh "$script_dir/build_yaml.sh"
bash "$script_dir/build_html_parser.sh"
bash "$script_dir/build_gd.sh"
# Opcode.pm reads its operation masks from POD stored after __DATA__.
sh "$REPO_DIR/pipeline/prepare-prefix.sh"
# PG 2.17's nested macro evaluation exceeded a 24 MiB WASI stack.
STACK_SIZE=33554432 INITIAL_MEMORY=67108864 sh "$REPO_DIR/pipeline/build-wasm.sh"
test -s "$WASM_DIR/zeroperl.wasm"
{
	printf 'ZeroPerl\n\n'
	cat "$REPO_DIR/LICENSE"
	printf '\nPerl %s (including mro, Socket and Storable)\n\n' "$PERL_VERSION"
	cat "$WASM_DIR/Artistic" "$WASM_DIR/Copying"
	sed -n '1,14p' "$WASM_DIR/dist/Storable/README"
	printf '\nYAML::XS\n\n'
	cat "$work_dir/yaml-licenses.txt"
	printf '\nzlib\n\n'
	tar -xzOf "$cache/$zlib_archive" zlib-1.3.1/LICENSE
	printf '\nbzip2\n\n'
	tar -xzOf "$cache/$bzip2_archive" bzip2-1.0.8/LICENSE
	printf '\nHTML::Parser\n\n'
	cat "$PREFIX/lib/$PERL_VERSION/HTML/Parser.LICENSE"
	printf '\nGD, libgd and libpng\n\n'
	cat "$PREFIX/lib/$PERL_VERSION/GD.LICENSE"
	cat "$work_dir/wasi-sdk-licenses.txt"
} > "$work_dir/wasi-licenses.txt"
mv "$work_dir/wasi-licenses.txt" "$(dirname "$output")/wasi-licenses.txt"
mv "$WASM_DIR/zeroperl.wasm" "$output"
printf 'Built %s\n' "$output"
