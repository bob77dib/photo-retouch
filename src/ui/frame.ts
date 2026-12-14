/** Resolves after the browser has painted a frame, so a status message shows before heavy synchronous work. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
