/** Exit animation before removing something from the screen. With "reduce motion", it does not wait. */
export function leave(targets: (Element | null)[], keyframes: (el: Element) => Keyframe, ms = 180) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return Promise.all(targets.map((el) => el?.animate([keyframes(el)], { duration: still ? 1 : ms, easing: 'ease-in', fill: 'forwards' }).finished));
}
