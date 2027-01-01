import React, { useEffect, useRef, useState, useCallback } from "react";

export interface ScrollFadeStripProps {
  children: React.ReactNode;
  className?: string;
  id?: string;
  fadeSize?: number;
  innerRef?: React.RefObject<HTMLDivElement | null>;
  role?: React.AriaRole;
  ariaLabel?: string;
}

/**
 * Horizontal scroll container that renders subtle edge fade hints ONLY on the
 * side(s) with off-screen content. Uses CSS mask-image so it blends seamlessly
 * over light, dark, and frosted glass surfaces in both LTR and RTL.
 */
export const ScrollFadeStrip: React.FC<ScrollFadeStripProps> = ({
  children,
  className = "",
  id,
  fadeSize = 22,
  innerRef,
  role,
  ariaLabel,
}) => {
  const localRef = useRef<HTMLDivElement>(null);
  const ref = innerRef ?? localRef;
  const [fade, setFade] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const updateFade = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setFade((prev) =>
        prev.left || prev.right ? { left: false, right: false } : prev,
      );
      return;
    }
    const isRtl = getComputedStyle(el).direction === "rtl";
    // Normalize scroll position to physical distance from the left edge
    const raw = el.scrollLeft;
    const fromLeft = isRtl
      ? raw <= 0
        ? maxScroll + raw
        : raw
      : raw;
    const hasLeft = fromLeft > 2;
    const hasRight = maxScroll - fromLeft > 2;
    setFade((prev) =>
      prev.left === hasLeft && prev.right === hasRight
        ? prev
        : { left: hasLeft, right: hasRight },
    );
  }, [ref]);

  useEffect(() => {
    updateFade();
    const el = ref.current;
    if (!el) return;

    const ro = new ResizeObserver(updateFade);
    ro.observe(el);
    window.addEventListener("resize", updateFade, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateFade);
    };
  }, [ref, updateFade]);

  let maskImage: string | undefined;
  if (fade.left && fade.right) {
    maskImage = `linear-gradient(to right, transparent 0px, black ${fadeSize}px, black calc(100% - ${fadeSize}px), transparent 100%)`;
  } else if (fade.left) {
    maskImage = `linear-gradient(to right, transparent 0px, black ${fadeSize}px, black 100%)`;
  } else if (fade.right) {
    maskImage = `linear-gradient(to right, black 0px, black calc(100% - ${fadeSize}px), transparent 100%)`;
  }

  return (
    <div
      id={id}
      ref={ref}
      role={role}
      aria-label={ariaLabel}
      onScroll={updateFade}
      style={
        maskImage
          ? {
              maskImage,
              WebkitMaskImage: maskImage,
            }
          : undefined
      }
      className={className}
    >
      {children}
    </div>
  );
};
