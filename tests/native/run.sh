#!/usr/bin/env bash
set -euo pipefail
umask 077

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
cache="$repo/.cache/pg-pages"
profile_fields=$(node --input-type=module - "$repo/devel/pages_runtime/pg_profile.mjs" <<'JS'
const { profile } = await import(process.argv[2]);
console.log([profile.id, profile.release, profile.revision].join('\t'));
JS
)
IFS=$'\t' read -r PG_TEST_PROFILE PG_TEST_RELEASE PG_TEST_REVISION <<< "$profile_fields"
export PG_TEST_PROFILE PG_TEST_RELEASE PG_TEST_REVISION
if [[ $# -gt 0 ]]; then
    output=$1
    shift
else
    output="$cache/native-reference-$PG_TEST_PROFILE.json"
fi

PG_ROOT=$(node "$repo/devel/pages_runtime/stage_runtime.mjs" --pg-only)
export PG_ROOT
export BIOLOGY_PROBLEMS_ROOT="${BIOLOGY_PROBLEMS_ROOT:-$repo/../PROBLEMS/biology-problems}"

native_perl=${PERL:-perl}
if [[ -z ${PERL:-} && -x /opt/homebrew/opt/perl/bin/perl ]]; then
    native_perl=/opt/homebrew/opt/perl/bin/perl
fi
native_deps="$cache/native-deps"
export PERL5LIB="$PG_ROOT/lib:$native_deps/lib/perl5${PERL5LIB:+:$PERL5LIB}"
if [[ "$PG_TEST_PROFILE" == libretexts-adapt ]]; then
    export PERL5LIB="$repo/src/perl/legacy/lib:$PERL5LIB"
    export PG_PAGES_LEGACY_CONFIG="$repo/src/perl/legacy/pg_config.yml"
fi
export PERL_HASH_SEED=0 PERL_PERTURB_KEYS=0
# The renderer does not use optional XS accelerators from the caller's Perl installation.
export MOJO_NO_ASYNC=1 MOJO_NO_CRYPTX=1 PERL_JSON_BACKEND=JSON::PP

if ! "$native_perl" -MDBI -MClass::Accessor -MClass::Tiny -MGD -MHTML::Parser \
    -MJSON -MLocale::Maketext::Lexicon -MMojolicious -MTie::IxHash -MTypes::Serialiser \
    -MURI -MUUID::Tiny -MYAML::XS -e 1 2>/dev/null; then
    cpanm_path=$(command -v cpanm) || { echo 'cpanm is required to prepare the native Perl test dependencies.' >&2; exit 1; }
    PERL_CPANM_HOME="$cache/cpanm" "$native_perl" "$cpanm_path" \
        --local-lib "$native_deps" --mirror https://cpan.metacpan.org \
        --no-man-pages --notest \
        DBI@1.656 Class::Accessor@0.51 Class::Tiny@1.008 GD@2.91 HTML::Parser@3.87 \
        JSON@4.11 Locale::Maketext::Lexicon@1.00 Mojolicious@9.54 Tie::IxHash@1.23 \
        Types::Serialiser@1.01 URI@5.40 UUID::Tiny@1.04 YAML::XS@v0.910.0 >&2
fi

mkdir -p -- "$(dirname -- "$output")"
exec "$native_perl" "$repo/tests/native/generate_reference.pl" "$output" "$@"
