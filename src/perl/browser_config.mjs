export function browserConfig(defaults) {
  const moduleList = /^modules:\n((?:  -[^\n]+\n)+)/m.exec(defaults)?.[0];
  if (!moduleList) throw new Error("The pinned PG module list could not be read.");
  // The browser uses MathJax for TeX. ImageGenerator needs a native TeX process and database.
  return moduleList.replace(/^  - \[LaTeXImage\]\n/m, "");
}
