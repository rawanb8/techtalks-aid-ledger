import Image from "next/image";
import type { ReactNode } from "react";

import { cn } from "../../lib/cn";

import { CalmPattern } from "./CalmPattern";

export type MediaKind = "illustration" | "image" | "calm";
export type MediaAspect = "square" | "landscape" | "wide" | "portrait" | "fill";
export type MediaShape = "rounded" | "arch" | "curve";
export type MediaFade = "none" | "left" | "bottom";

const ASPECTS: Record<MediaAspect, string> = {
  square: "aspect-square",
  landscape: "aspect-[4/3]",
  wide: "aspect-[16/9]",
  portrait: "aspect-[4/5]",
  fill: "h-full min-h-48",
};

/** Frame shapes. arch: rounded top like a doorway. curve: one big curved side, like a photo collage cut. */
const SHAPES: Record<MediaShape, string> = {
  rounded: "rounded-[1.75rem]",
  arch: "rounded-t-[999px] rounded-b-[1.75rem]",
  curve: "rounded-[1.75rem] rounded-tl-[45%_60%]",
};

/** Soft fade of a photo into the surrounding background. */
const FADES: Record<MediaFade, string> = {
  none: "",
  left: "[mask-image:linear-gradient(to_right,transparent,black_30%)]",
  bottom: "[mask-image:linear-gradient(to_bottom,black_65%,transparent)]",
};

const BACKDROPS = {
  sand: { box: "bg-surface-muted", pattern: "text-decor/15" },
  teal: { box: "bg-primary-soft", pattern: "text-decor/20" },
  coral: { box: "bg-accent-soft", pattern: "text-decor-accent/25" },
} as const;

interface MediaSlotProps {
  /**
   * illustration: drawn artwork, shown whole.
   * image: photo, cropped to fill the frame.
   * calm: decorative pattern only.
   */
  kind: MediaKind;
  /** Path under /public, e.g. "/images/distribution-day.webp". */
  src?: string;
  /** Describe meaningful photos. Use "" for decorative ones. */
  alt?: string;
  aspect?: MediaAspect;
  shape?: MediaShape;
  /** Photos only: fade an edge into the background. */
  fade?: MediaFade;
  tone?: keyof typeof BACKDROPS;
  /** Shown when there is no `src`, e.g. an inline illustration component. Defaults to a calm pattern. */
  fallback?: ReactNode;
  /** Laid over the media, e.g. a <Sticker>. */
  overlay?: ReactNode;
  className?: string;
  priority?: boolean;
}

/**
 * A reserved place for a photo or illustration. Until a file is added it shows
 * `fallback` (or a calm pattern), so layouts look finished now; later just pass
 * `src` with a file from public/images or public/illustrations.
 */
export function MediaSlot({
  kind,
  src,
  alt = "",
  aspect = "landscape",
  shape = "rounded",
  fade = "none",
  tone = "sand",
  fallback,
  overlay,
  className,
  priority,
}: MediaSlotProps) {
  const backdrop = BACKDROPS[tone];
  const showMedia = kind !== "calm" && Boolean(src);

  return (
    <div className={cn("relative", ASPECTS[aspect], className)}>
      <div
        className={cn(
          "absolute inset-0 overflow-hidden",
          SHAPES[shape],
          showMedia && kind === "image" ? FADES[fade] : backdrop.box,
        )}
        data-media-kind={kind}
        data-media-empty={showMedia ? undefined : "true"}
      >
        {showMedia && src ? (
          <Image
            src={src}
            alt={alt}
            fill
            priority={priority}
            sizes="(min-width: 1024px) 45vw, 100vw"
            className={kind === "image" ? "object-cover" : "object-contain p-6"}
          />
        ) : (
          (fallback ?? <CalmPattern className={backdrop.pattern} />)
        )}
      </div>
      {overlay}
    </div>
  );
}
