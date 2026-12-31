/**
 * Whether a key press belongs to an open menu or dialog, so that window-wide shortcuts leave it
 * alone. The target is checked too, because Escape may already have closed the layer.
 */
export function isForOpenLayer(e: KeyboardEvent): boolean {
  const layers = '[role="menu"], [role="dialog"], [role="alertdialog"]'
  const target = e.target instanceof Element ? e.target : null
  return Boolean(target?.closest(layers) || document.querySelector(layers))
}
