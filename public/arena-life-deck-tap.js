// Cosmetic only. The count badge is a sibling of the button and stays still.
// Individual transforms preserve the table perspective and reversed opponent art.
export function tapLifeDeck(button) {
  const stack = button.querySelector('.life-deck-stack');
  if (!stack?.animate || stack.matches('.is-shuffling,.is-available') ||
      button.matches(':disabled,[aria-disabled="true"],.is-available,[data-action],[data-pile]') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const id = 'life-deck-tap';
  // Repeated taps restart this press alone, leaving other animations untouched.
  stack.getAnimations().find(animation => animation.id === id)?.cancel();
  const tilt = button.closest('.opponent') ? -1 : 1;
  const rest = {translate:'0px 0px', rotate:'0deg', scale:'1 1'};
  stack.animate([
    rest,
    {translate:'0px 1.6%', rotate:`${tilt * .8}deg`, scale:'.996 .974', offset:.26},
    {translate:'0px -.5%', rotate:`${tilt * -.33}deg`, scale:'1 1.005', offset:.61},
    rest
  ], {id, duration:235, easing:'ease-out'});
}
