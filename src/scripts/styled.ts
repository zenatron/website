/**
 * The canvases read their colours from the site's CSS tokens. Now and then
 * a script runs before the stylesheet has applied (a cold cache, a slow
 * phone, a tab restored in the background): the tokens read as empty, the
 * canvas falls back to black and white, and stays that way until a reload.
 *
 * whenStyled calls back once the tokens can be read, if they can't yet: on
 * the next frames, and at the page's load event as a backstop. When they're
 * already there it does nothing, since the caller has its colours.
 */
export function whenStyled(cb: () => void) {
  const ready = () =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--c-text")
      .trim() !== "";
  if (ready()) return;
  let done = false;
  const fire = () => {
    if (done || !ready()) return false;
    done = true;
    cb();
    return true;
  };
  let tries = 0;
  const poll = () => {
    if (!fire() && tries++ < 600) requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
  addEventListener("load", fire, { once: true });
  addEventListener("pageshow", fire, { once: true });
}
