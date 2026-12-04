export function initVisibleMarquee({ slider, track, speed }) {
  if (!slider || !track) return () => {};

  slider.__visibleMarqueeCleanup?.();

  let offset = 0;
  let loopWidth = track.scrollWidth / 2;
  let frame = 0;
  let isVisible = false;
  let isHovered = false;
  let isFocused = false;
  let isDestroyed = false;
  let intersectionObserver = null;
  let resizeObserver = null;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

  function shouldAnimate() {
    return !isDestroyed
      && isVisible
      && !isHovered
      && !isFocused
      && !document.hidden
      && !reducedMotion?.matches;
  }

  function stop() {
    if (!frame) return;
    window.cancelAnimationFrame(frame);
    frame = 0;
  }

  function schedule() {
    if (shouldAnimate()) {
      if (!frame) frame = window.requestAnimationFrame(step);
    } else {
      stop();
    }
  }

  function step() {
    frame = 0;
    if (!shouldAnimate()) return;

    if (loopWidth > 0) {
      offset -= speed;
      if (Math.abs(offset) >= loopWidth) offset = 0;
      track.style.transform = `translateX(${offset}px)`;
    }

    schedule();
  }

  function measureTrack() {
    loopWidth = track.scrollWidth / 2;
    if (loopWidth > 0 && Math.abs(offset) >= loopWidth) offset = 0;
  }

  function handleVisibilityChange() {
    schedule();
  }

  function handleMotionPreferenceChange() {
    schedule();
  }

  function handleMouseEnter() {
    isHovered = true;
    schedule();
  }

  function handleMouseLeave() {
    isHovered = false;
    schedule();
  }

  function handleFocusIn() {
    isFocused = true;
    schedule();
  }

  function handleFocusOut(event) {
    if (slider.contains(event.relatedTarget)) return;
    isFocused = false;
    schedule();
  }

  function cleanup() {
    if (isDestroyed) return;
    isDestroyed = true;
    stop();
    intersectionObserver?.disconnect();
    resizeObserver?.disconnect();
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    slider.removeEventListener("mouseenter", handleMouseEnter);
    slider.removeEventListener("mouseleave", handleMouseLeave);
    slider.removeEventListener("focusin", handleFocusIn);
    slider.removeEventListener("focusout", handleFocusOut);
    window.removeEventListener("resize", measureTrack);
    if (reducedMotion?.removeEventListener) {
      reducedMotion.removeEventListener("change", handleMotionPreferenceChange);
    } else {
      reducedMotion?.removeListener?.(handleMotionPreferenceChange);
    }
    if (slider.__visibleMarqueeCleanup === cleanup) {
      delete slider.__visibleMarqueeCleanup;
    }
  }

  slider.__visibleMarqueeCleanup = cleanup;
  slider.addEventListener("mouseenter", handleMouseEnter, { passive: true });
  slider.addEventListener("mouseleave", handleMouseLeave, { passive: true });
  slider.addEventListener("focusin", handleFocusIn);
  slider.addEventListener("focusout", handleFocusOut);
  document.addEventListener("visibilitychange", handleVisibilityChange, { passive: true });
  if (reducedMotion?.addEventListener) {
    reducedMotion.addEventListener("change", handleMotionPreferenceChange);
  } else {
    reducedMotion?.addListener?.(handleMotionPreferenceChange);
  }

  if ("IntersectionObserver" in window) {
    intersectionObserver = new IntersectionObserver(([entry]) => {
      if (!slider.isConnected) {
        cleanup();
        return;
      }
      isVisible = Boolean(entry?.isIntersecting && entry.intersectionRatio > 0);
      schedule();
    });
    intersectionObserver.observe(slider);
  } else {
    isVisible = true;
  }

  if ("ResizeObserver" in window) {
    resizeObserver = new ResizeObserver(measureTrack);
    resizeObserver.observe(track);
  } else {
    window.addEventListener("resize", measureTrack, { passive: true });
  }

  schedule();
  return cleanup;
}
