# This file is vendored. Local changes can and will be overwritten by propagation.

"""Offline package.json convention checks for TypeScript projects."""

import importlib.util
import pathlib


REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
CHECKER_PATH = REPO_ROOT / "devel" / "check_typescript_package_policy.py"

SPEC = importlib.util.spec_from_file_location("package_policy", CHECKER_PATH)
PACKAGE_POLICY = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(PACKAGE_POLICY)


#============================================
def test_root_manifest_obeys_policy() -> None:
	"""The Pages site's npm manifest obeys the stable dependency policy."""
	assert PACKAGE_POLICY.check_manifest(str(REPO_ROOT / "package.json")) == []
