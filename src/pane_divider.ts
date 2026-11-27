const minimum = 25;
const maximum = 75;
const midpoint = 50;
const step = 5;

export function setupPaneDivider(
  workspace: HTMLElement,
  divider: HTMLElement,
  splitter: HTMLElement,
  morePreview: HTMLButtonElement,
  moreEditor: HTMLButtonElement,
): void {
  let editorWidth = midpoint;
  let dragStart: { x: number; editorWidth: number; paneSpace: number } | undefined;

  function resize(percent: number): void {
    editorWidth = Math.round(Math.max(minimum, Math.min(maximum, percent)));
    workspace.style.setProperty("--editor-width", `${editorWidth}fr`);
    workspace.style.setProperty("--preview-width", `${100 - editorWidth}fr`);
    splitter.setAttribute("aria-valuenow", String(editorWidth));
    splitter.setAttribute("aria-valuetext", `${editorWidth}% editor width`);
  }

  splitter.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || dragStart) return;
    const style = getComputedStyle(workspace);
    dragStart = {
      x: event.clientX,
      editorWidth,
      paneSpace:
        workspace.clientWidth -
        divider.offsetWidth -
        Number.parseFloat(style.paddingInlineStart) -
        Number.parseFloat(style.paddingInlineEnd),
    };
    splitter.setPointerCapture(event.pointerId);
  });

  splitter.addEventListener("pointermove", (event) => {
    if (!dragStart || !splitter.hasPointerCapture(event.pointerId)) return;
    const change = ((event.clientX - dragStart.x) / dragStart.paneSpace) * 100;
    resize(dragStart.editorWidth + change);
  });

  splitter.addEventListener("lostpointercapture", () => {
    dragStart = undefined;
  });

  splitter.addEventListener("keydown", (event) => {
    const targets: Record<string, number> = {
      ArrowLeft: editorWidth - step,
      ArrowRight: editorWidth + step,
      Home: minimum,
      End: maximum,
      Enter: midpoint,
    };
    const target = targets[event.key];
    if (typeof target !== "number") return;
    event.preventDefault();
    resize(target);
  });

  morePreview.addEventListener("click", () => resize(editorWidth - step));
  moreEditor.addEventListener("click", () => resize(editorWidth + step));
  splitter.setAttribute("aria-valuemin", String(minimum));
  splitter.setAttribute("aria-valuemax", String(maximum));
  resize(midpoint);
  divider.hidden = false;
}
