# shellcheck shell=bash
case "$(uname -s)-$(uname -m)" in
	Darwin-arm64)
		platform=arm64-macos
		sdk_digest=055c3dc2766772c38e71a05d353e35c322c7b2c6458a36a26a836f9808a550f8
		binaryen_digest=86a2c960ff62c6d2ea6009d1f89745c22c70100d394a095eab45eb941bdaa24c
		;;
	Linux-x86_64)
		platform=x86_64-linux
		sdk_digest=b7d4d944c88503e4f21d84af07ac293e3440b1b6210bfd7fe78e0afd92c23bc2
		binaryen_digest=0290c3779fedf592b8da0ded3032ff55c41a2b7bfa2d6bf7b7bac6f0e6e28963
		;;
	*)
		echo 'Building the Pages Perl runtime requires macOS arm64 or Linux x86-64.' >&2
		exit 1
		;;
esac

for command in clang clang++ cmake curl make node patch perl python3 shasum tar; do
	command -v "$command" >/dev/null || { echo "Missing build command $command." >&2; exit 1; }
done
export PG_HOST_CLANG PG_HOST_CLANGXX
PG_HOST_CLANG=$(command -v clang)
PG_HOST_CLANGXX=$(command -v clang++)

download() {
	local file="$cache/$1" sha=$2 url=$3 pending
	if [[ ! -f "$file" ]] || ! printf '%s  %s\n' "$sha" "$file" | shasum -a 256 -cs -; then
		pending=$(mktemp "$cache/.download.XXXXXX")
		if ! curl --retry 3 --proto '=https' --proto-redir '=https' -fsSLo "$pending" "$url"; then
			printf 'Download failed for %s from %s.\n' "$1" "$url" >&2
		elif ! printf '%s  %s\n' "$sha" "$pending" | shasum -a 256 -cs -; then
			printf 'SHA-256 verification failed for %s from %s (expected %s).\n' "$1" "$url" "$sha" >&2
		else
			mv "$pending" "$file"
			return
		fi
		rm -f "$pending"
		return 1
	fi
}

# WASI SDK 27 pins these revisions of the libraries linked into Perl/Wasm.
wasi_sdk_notices() {
	local libc=3f7eb4c7d6ede4dde3c4bffa6ed14e8d656fe93f llvm=87f0227cb60147a26a1eeb4fb06e3b505e9c7261 file
	local archive="wasi-libc-$libc.tar.gz" compiler_rt="compiler-rt-$llvm-LICENSE.TXT"
	download "$archive" 6bb86e09dc5ed43260e81176537d702568689cf4203b8beb1f505609c4139ca5 \
		"https://codeload.github.com/WebAssembly/wasi-libc/tar.gz/$libc"
	download "$compiler_rt" 1a8f1058753f1ba890de984e48f0242a3a5c29a6a8f2ed9fd813f36985387e8d \
		"https://raw.githubusercontent.com/llvm/llvm-project/$llvm/compiler-rt/LICENSE.TXT"
	printf '\nWASI libc (%s)\n' "$libc"
	for file in LICENSE{,-APACHE,-APACHE-LLVM,-MIT} libc-bottom-half/cloudlibc/LICENSE \
		libc-top-half/musl/COPYRIGHT fts/musl-fts/COPYING; do
		printf '\n%s\n\n' "$file"
		tar -xzOf "$cache/$archive" "wasi-libc-$libc/$file"
	done
	printf '\ndlmalloc\n\n'
	tar -xzOf "$cache/$archive" "wasi-libc-$libc/dlmalloc/src/malloc.c" | sed -n '2,5p'
	printf '\nLLVM compiler-rt (%s)\n\n' "$llvm"
	cat "$cache/$compiler_rt"
}

revision=c28db5dd4fc9660e67117dfdb9f18a43623f5f3d
export PERL_VERSION=5.42.0
sdk="wasi-sdk-27.0-$platform.tar.gz"
binaryen="binaryen-version_124-$platform.tar.gz"
perl_archive="perl-$PERL_VERSION.tar.gz"
zeroperl_archive="zeroperl-$revision.tar.gz"
zlib_archive=zlib-1.3.1.tar.gz
bzip2_archive=bzip2-1.0.8.tar.gz
download "$sdk" "$sdk_digest" "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-27/$sdk"
download "$binaryen" "$binaryen_digest" "https://github.com/WebAssembly/binaryen/releases/download/version_124/$binaryen"
download "$zeroperl_archive" 25d980a2f48ed735dc99372937aff69804503b0705584b192953d053262f8098 \
	"https://codeload.github.com/6over3/zeroperl/tar.gz/$revision"
download "$perl_archive" e093ef184d7f9a1b9797e2465296f55510adb6dab8842b0c3ed53329663096dc \
	"https://www.cpan.org/src/5.0/$perl_archive"
download "$zlib_archive" 9a93b2b7dfdac77ceba5a558a580e74667dd6fede4585b91eefb60f03b72df23 \
	"https://github.com/madler/zlib/releases/download/v1.3.1/$zlib_archive"
download "$bzip2_archive" ab5a03176ee106d3f0fa90e381da478ddae405918153cca248e682cd0c4a2269 \
	"https://sourceware.org/pub/bzip2/$bzip2_archive"

export REPO_DIR="$work_dir/zeroperl" WASM_DIR="$work_dir/wasm"
export NATIVE_DIR="$root_dir/.cache/pg-pages/native-perl-$PERL_VERSION-$platform"
export WASI_SDK_PATH="$work_dir/sdk" BINARYEN_DIR="$work_dir/binaryen"
export DESTDIR="$work_dir/install" PREFIX="$work_dir/install/zeroperl"
export PG_PERL_ARCHIVE="$cache/$perl_archive"
export PG_WASI_DOWNLOADS="$cache" PG_WASI_BUILD_DIR="$work_dir"
export NPROC=${NPROC:-4}
export TRIM=false BUILD_EXIFTOOL=false
mkdir -p "$REPO_DIR" "$WASI_SDK_PATH" "$BINARYEN_DIR" "$work_dir/bin"
tar -xzf "$cache/$sdk" --strip-components=1 -C "$WASI_SDK_PATH"
tar -xzf "$cache/$binaryen" --strip-components=1 -C "$BINARYEN_DIR"
tar -xzf "$cache/$zeroperl_archive" --strip-components=1 -C "$REPO_DIR"
chmod +x "$REPO_DIR"/wasi-bin/*
find "$WASI_SDK_PATH/share/wasi-sysroot" -name setjmp.h -delete
if [[ -x /opt/homebrew/opt/python@3.12/bin/python3.12 ]]; then
	ln -s /opt/homebrew/opt/python@3.12/bin/python3.12 "$work_dir/bin/python3"
fi
export PATH="$work_dir/bin:$BINARYEN_DIR/bin:$PATH"
