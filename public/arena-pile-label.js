// Pile names belong to the viewer. Both templates share the same 'removed' zone.
export function removedPileLabel(view=globalThis.document?.documentElement?.dataset?.cardView) {
  return view==='classic' ? 'Removed from Game' : 'Banished';
}
