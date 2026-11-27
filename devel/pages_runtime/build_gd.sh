#!/usr/bin/env bash
set -euo pipefail
work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT
cd "$work_dir"
fetch_source() {
    local name=$1 url=$2 checksum=$3
    curl --retry 3 --proto '=https' --proto-redir '=https' -fsSLo "$name.tar.gz" "$url"
    printf '%s  %s\n' "$checksum" "$name.tar.gz" | shasum -a 256 -c -
    mkdir "$name"
    tar -xzf "$name.tar.gz" --strip-components=1 -C "$name"
}
fetch_source libpng https://codeload.github.com/pnggroup/libpng/tar.gz/v1.6.59 \
    2540302a1844ad2b2b501977abecfa850f265f97b78f065a712ab4074a89f5b5
fetch_source libgd https://codeload.github.com/libgd/libgd/tar.gz/gd-2.3.3 \
    24429f9d0dbe0f865aaa4b1a63558242396ba9134e6cfd32ca5e486a84483350
gd_xs_version=2.91
fetch_source perl-gd "https://cpan.metacpan.org/authors/id/R/RU/RURBAN/GD-$gd_xs_version.tar.gz" \
    45c9bc5a7319987cb3ec19ed31ed602df27aadecefda144a5667c9721e94df01

# libpng's longjmp callback uses the C array form of jmp_buf.
mkdir compat
cp "$REPO_DIR/stubs/setjmp.h" compat/zeroperl_setjmp.h
cat > compat/setjmp.h <<'EOF'
#ifndef PAGES_GD_SETJMP_H
#define PAGES_GD_SETJMP_H
#define jmp_buf zeroperl_jmp_buf
#include "zeroperl_setjmp.h"
#undef jmp_buf
#undef setjmp
#undef longjmp
typedef asyncjmp_jmp_buf jmp_buf[1];
#define setjmp(env) asyncjmp_setjmp((env)[0])
#define longjmp _asyncjmp_longjmp
#endif
EOF

# libgd uses syslog priority constants for its own stderr handler.
cat > compat/syslog.h <<'EOF'
#define LOG_ERR 3
#define LOG_WARNING 4
#define LOG_NOTICE 5
#define LOG_INFO 6
#define LOG_DEBUG 7
EOF

sysroot="$WASI_SDK_PATH/share/wasi-sysroot"
cross_flags=(
    "-DCMAKE_TOOLCHAIN_FILE=$WASI_SDK_PATH/share/cmake/wasi-sdk.cmake"
    "-DWASI_SDK_PREFIX=$WASI_SDK_PATH"
    "-DZLIB_INCLUDE_DIR=$sysroot/include"
    "-DZLIB_LIBRARY=$sysroot/lib/wasm32-wasi/libz.a"
    "-DCMAKE_C_FLAGS=-I\"$work_dir/compat\""
    -DCMAKE_BUILD_TYPE=Release
)
cmake -S libpng -B png-build "${cross_flags[@]}" \
    -DPNG_SHARED=OFF -DPNG_TESTS=OFF -DPNG_TOOLS=OFF -DPNG_EXECUTABLES=OFF \
    -DPNG_HARDWARE_OPTIMIZATIONS=OFF
cmake --build png-build --target png_static --parallel "${NPROC:-4}"

# WWPlot draws with built-in bitmap fonts and writes PNG files.
# WASI has no tmpfile. Use libgd's uncompressed BMP fallback for nonseekable output.
perl -pi -e 's/= tmpfile\(\)/= NULL/' libgd/src/gd_bmp.c
cmake -S libgd -B gd-build "${cross_flags[@]}" \
    "-DPNG_PNG_INCLUDE_DIR=$work_dir/png-build;$work_dir/libpng" \
    "-DPNG_LIBRARY=$work_dir/png-build/libpng.a" \
    -DBUILD_STATIC_LIBS=ON -DBUILD_SHARED_LIBS=OFF -DENABLE_PNG=ON -DENABLE_CPP=OFF
cmake --build gd-build --target gd_static --parallel "${NPROC:-4}"

(
    cd perl-gd
    perl -MExtUtils::ParseXS -e 'ExtUtils::ParseXS::process_file(filename => "GD.xs", output => "GD.c")'
    "$WASI_SDK_PATH/bin/clang" --target=wasm32-wasi -O3 -flto -DNO_MATHOMS \
        -D_WASI_EMULATED_SIGNAL -DHAVE_PNG -DHAVE_UNCLOSEDPOLY -DVERSION_33 \
        "-DVERSION=\"$gd_xs_version\"" "-DXS_VERSION=\"$gd_xs_version\"" \
        -include "$sysroot/include/wasm32-wasi/fcntl.h" \
        -I"$WASM_DIR" -I"$REPO_DIR/stubs" -I../libgd/src -c GD.c -o GD.o
)
"$WASI_SDK_PATH/bin/llvm-ar" -M <<'EOF'
create GD.a
addmod perl-gd/GD.o
addlib gd-build/Bin/libgd_static.a
addlib png-build/libpng.a
save
end
EOF
archive_dir="$WASM_DIR/lib/auto/GD"
module_dir="$PREFIX/lib/$PERL_VERSION"
mkdir -p "$archive_dir" "$module_dir"
cp GD.a "$archive_dir/"
cp -R perl-gd/lib/GD.pm perl-gd/lib/GD "$module_dir/"
{
    printf 'Perl GD %s\n\n' "$gd_xs_version"
    cat perl-gd/LICENSE
    printf '\nlibgd 2.3.3\n\n'
    cat libgd/COPYING
    printf '\nlibpng 1.6.59\n\n'
    cat libpng/LICENSE
} > "$module_dir/GD.LICENSE"
