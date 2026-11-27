#!/usr/bin/env bash
set -euo pipefail

# Keep Perl's host probes on the selected native compiler.
perl -pi -e "
    s{'/usr/bin/clang\+\+'}{os.environ['PG_HOST_CLANGXX']}g;
    s{'/usr/bin/clang'}{os.environ['PG_HOST_CLANG']}g;
" "$REPO_DIR/wasi-bin/wasic" "$REPO_DIR/wasi-bin/wasiconfigure" "$REPO_DIR/wasi-bin/wasimake"

# Keep the guest's configured /zeroperl path while staging it under DESTDIR.
perl -pi -e '
	s!curl -fsSL "\$URLPERL" \| tar -xzf -!tar -xzf "\$PG_PERL_ARCHIVE"!;
	s/-Dhintfile=wasi/-Dhintfile=wasi -Dfirstmakefile=GNUmakefile/;
	s/\bsed -i /sed -i.bak /;
	print "sed -i.bak -e \"s|^ar=.*|ar=\x27\$WASI_SDK_PATH/bin/llvm-ar\x27|\" -e \"s|^full_ar=.*|full_ar=\x27\$WASI_SDK_PATH/bin/llvm-ar\x27|\" config.sh\n" if /^sh \.\/Configure -S/;
	print "sed -i.bak \"s/^i_sysun=.*/i_sysun=\x27undef\x27/\" config.sh\n" if /^sh \.\/Configure -S/;
	s/^wasimake make install\s*$/wasimake make install.perl INSTALL_DEPENDENCE= DESTDIR="\$DESTDIR"\n/;
' "$REPO_DIR/pipeline/build-wasi-perl.sh"
perl -pi -e '
	s!"/zeroperl/!"\$PREFIX/!g;
	s! /zeroperl! "\$PREFIX"!g unless /--prefix/;
	s!-i /zeroperl!-i "\$PREFIX"! if /--prefix/;
	s!-name "\*\.h" -o -executable!-name "*.h" -o -perm -0100 -o -perm -0010 -o -perm -0001!;
' "$REPO_DIR/pipeline/prepare-prefix.sh"
perl -pi -e '
	s!WORK="/tmp/wasi-libs"!WORK="\$PG_WASI_BUILD_DIR/wasi-libs"!;
	s!curl -fsSL ".*zlib-\$\{ZLIB_VERSION\}\.tar\.gz" \| tar -xzf -!tar -xzf "\$PG_WASI_DOWNLOADS/zlib-\$ZLIB_VERSION.tar.gz"!;
	s!curl -fsSL ".*bzip2-\$\{BZIP2_VERSION\}\.tar\.gz" \| tar -xzf -!tar -xzf "\$PG_WASI_DOWNLOADS/bzip2-\$BZIP2_VERSION.tar.gz"!;
	s!\$\(nproc\)!\$NPROC!g;
	s!^make -j"\$NPROC" libz\.a$!make -j"\$NPROC" libz.a AR="\$AR" ARFLAGS=rcs!;
	s!^make install$!cp libz.a "\$LIBDIR/"\ncp zlib.h zconf.h "\$INCDIR/"!;
' "$REPO_DIR/pipeline/build-wasi-libs.sh"
perl -pi -e '
	s!/opt/binaryen!\$BINARYEN_DIR!g;
	s!/opt/wasi-sdk/share!\$WASI_SDK_PATH/share!g;
' "$REPO_DIR/pipeline/build-wasm.sh"
# Mojo::Util imports Pod::Usage and its Pod dependencies.
perl -ni -e 'print unless m{^lib/\{VERSION\}/Pod(?:/|$)}' "$REPO_DIR/tools/delete.txt"
perl -pi -e 's/fs\.rmdirSync\(/fs.rmSync(/' "$REPO_DIR/tools/delete.js"

# ZeroPerl loads these XS bootstrap symbols directly because WASI has no dlopen.
perl -pi -e '
	s/\b(?:Storable|Socket) //g if /^noextensions=/;
	s/Opcode/Opcode Storable Socket/ if /^static_ext=/
' "$REPO_DIR/pipeline/hints-wasi.sh"
extensions=(mro Storable Socket YAML::XS::LibYAML HTML::Parser GD)
for extension in "${extensions[@]}"; do
	symbol=${extension//::/__}
	archive="${extension//:://}/${extension##*::}.a"
	EXT_NAME="$extension" EXT_SYMBOL="$symbol" perl -pi -e '
		print "EXTERN_C void boot_$ENV{EXT_SYMBOL}(pTHX_ CV *cv);\n" if /^EXTERN_C void boot_Opcode/;
		print qq{  newXS("$ENV{EXT_NAME}::bootstrap", boot_$ENV{EXT_SYMBOL}, file);\n} if /newXS\("Opcode::bootstrap"/
	' "$REPO_DIR/stubs/zeroperl.c"
	EXT_ARCHIVE="$archive" perl -pi -e 'print "    lib/auto/$ENV{EXT_ARCHIVE} \\\n" if m{lib/auto/Opcode/Opcode.a}' \
		"$REPO_DIR/pipeline/build-wasm.sh"
done
