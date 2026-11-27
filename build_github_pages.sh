#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

cache=.cache/pg-pages
selector=devel/pages_runtime/pg_profile.mjs
profile=$(node "$selector" id)
runtime_dir=$(node "$selector" runtimeDir)
core_dir=$(node "$selector" coreDir)
archive_sha=$(node "$selector" sha256)
runtime=(runtime.js files.json render.pl LICENSES.txt)
wasm=(zeroperl.wasm wasi-licenses.txt)
core=(core.json LICENSES.txt)
widgets=(
	rdkit/RDKit_minimal.js rdkit/RDKit_minimal.wasm rdkit/LICENSE
	jsmol/jsmol.json jsmol/LICENSE.txt jsmol/COPYRIGHT.txt jsmol/2LYZ-notice.txt
	jsmol/jquery-LICENSE.txt
)
fonts=(
	AtkinsonHyperlegibleNext-Variable.woff2 AtkinsonHyperlegibleNext-OFL.txt
	AtkinsonHyperlegibleMono-Variable.woff2 AtkinsonHyperlegibleMono-OFL.txt
)
sources=(index.html style.css preview.html preview.css main.ts engine_worker.ts preview_frame.ts)

if [[ ! -x node_modules/.bin/esbuild ]]; then
	printf 'Run npm ci --no-audit before building Pages.\n' >&2
	exit 1
fi
for source in "${sources[@]}"; do
	if [[ ! -s "src/$source" ]]; then
		printf 'Missing Pages source: src/%s\n' "$source" >&2
		exit 1
	fi
done
for staged in "$runtime_dir" "$core_dir"; do
	if [[ ! -r "$staged/.pages-sha256" ]] || [[ $(< "$staged/.pages-sha256") != "$archive_sha" ]]; then
		printf 'Missing or stale Pages assets for %s. Run npm run prepare:pages.\n' "$profile" >&2
		exit 1
	fi
done
for asset in "${runtime[@]/#/$runtime_dir/}" "${wasm[@]/#/$cache/runtime/}" \
	"${core[@]/#/$core_dir/}" "${widgets[@]/#/$cache/widgets/}"; do
	if [[ ! -s "$asset" ]]; then
		printf 'Missing Pages asset: %s. Run npm run prepare:pages.\n' "$asset" >&2
		exit 1
	fi
done

output=$(mktemp -d dist_assembly.XXXXXX)
trap 'rm -rf -- "$output"' EXIT
mkdir -p "$output/runtime" "$output/widgets/"{core,rdkit,jsmol} "$output/fonts"

node_modules/.bin/esbuild src/main.ts src/engine_worker.ts \
	--bundle --format=esm --target=es2020 --platform=browser --minify \
	--loader:.pg=text --loader:.pgml=text --legal-comments=linked --outdir="$output"
node_modules/.bin/esbuild src/preview_frame.ts \
	--bundle --format=iife --target=es2020 --platform=browser --minify \
	--legal-comments=linked --outfile="$output/preview_frame.js"

cp src/{index.html,style.css,preview.html,preview.css} "$output/"
cp "${fonts[@]/#/src/fonts/}" "$output/fonts/"
cp "${runtime[@]/#/$runtime_dir/}" "${wasm[@]/#/$cache/runtime/}" "$output/runtime/"
cp "${core[@]/#/$core_dir/}" "$output/widgets/core/"
for asset in "${widgets[@]}"; do
	cp "$cache/widgets/$asset" "$output/widgets/$asset"
done
cp LICENSE.GPL-3.0 "$output/"
touch "$output/.nojekyll"

chmod 755 "$output"
chmod 644 "$output/runtime/zeroperl.wasm"
rm -rf -- dist
mv "$output" dist
printf 'Built dist/ for GitHub Pages (%s).\n' "$profile"
