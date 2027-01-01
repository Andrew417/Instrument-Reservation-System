import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUp } from "lucide-react";

export interface BackToTopButtonProps {
  /** Pixel scroll offset before the button appears. */
  threshold?: number;
  /** Optional element ID to scroll to; defaults to window top (0). */
  targetId?: string;
  /** Tailwind bottom/offset classes so it clears FABs or sticky bars. */
  positionClass?: string;
  /** Optional custom label override. */
  label?: string;
}

export const BackToTopButton: React.FC<BackToTopButtonProps> = ({
  threshold = 420,
  targetId,
  positionClass = "bottom-[calc(var(--mobile-bottom-nav-height,0px)+0.75rem)] lg:bottom-6 end-4",
  label,
}) => {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let ticking = false;
    const update = () => {
      ticking = false;
      setVisible(window.scrollY > threshold);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);

  if (!visible) return null;

  const text = label || t("common.backToTop", { defaultValue: "Back to top" });

  const handleClick = () => {
    if (targetId) {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={text}
      title={text}
      className={`fixed z-30 ${positionClass} h-9 px-3 rounded-full bg-stone-900/90 hover:bg-stone-900 text-white border border-white/15 shadow-lg backdrop-blur-sm text-[11px] font-bold inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 animate-in fade-in duration-150`}
    >
      <ArrowUp className="w-3.5 h-3.5 shrink-0" />
      <span>{text}</span>
    </button>
  );
};
