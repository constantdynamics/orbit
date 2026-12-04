// Back stack for open sheets/overlays: the Android back button and Escape
// close the top-most one before navigating.
const stack: (() => void)[] = [];

export function pushBack(fn: () => void): () => void {
  stack.push(fn);
  return () => {
    const i = stack.lastIndexOf(fn);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Close the top-most overlay. Returns false when nothing was open. */
export function popBack(): boolean {
  const fn = stack[stack.length - 1];
  if (!fn) return false;
  fn();
  return true;
}
