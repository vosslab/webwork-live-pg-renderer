#!/bin/sh
set -eu

work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT
cd "$work_dir"
url=https://cpan.metacpan.org/authors/id/T/TI/TINITA/YAML-LibYAML-v0.910.0.tar.gz
curl --retry 3 --proto '=https' --proto-redir '=https' -fsSLo yaml.tar.gz "$url"
printf '%s  %s\n' 04310e9840b918383a5b9ae9ca4b3bde1b2771ec786c758bd2fffd79d409332b yaml.tar.gz |
	shasum -a 256 -c -
tar -xzf yaml.tar.gz --strip-components=1
cd LibYAML
perl -MExtUtils::ParseXS -e 'ExtUtils::ParseXS::process_file(filename => "LibYAML.xs", output => "LibYAML.c")'
for source in ./*.c; do
	"$WASI_SDK_PATH/bin/clang" --target=wasm32-wasi -O3 -flto -D_WASI_EMULATED_SIGNAL \
		-DHAVE_CONFIG_H '-DXS_VERSION="v0.910.0"' \
		-I. -I"$WASM_DIR" -I"$REPO_DIR/stubs" -c "$source" -o "${source%.c}.o"
done
archive="$WASM_DIR/lib/auto/YAML/XS/LibYAML/LibYAML.a"
mkdir -p "$(dirname "$archive")"
"$WASI_SDK_PATH/bin/llvm-ar" crs "$archive" ./*.o
cp -R lib/YAML "$PREFIX/lib/$PERL_VERSION/"
cp -R ../lib/YAML "$PREFIX/lib/$PERL_VERSION/"
{
	cat ../LICENSE
	printf '\nLibYAML\n\n'
	cat License
} > "$PG_WASI_BUILD_DIR/yaml-licenses.txt"
