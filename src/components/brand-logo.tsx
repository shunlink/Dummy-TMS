import Link from "next/link";
import { APP_NAME } from "@/lib/app-brand";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  /** Use "dark" on dark backgrounds (white logo), "light" on light backgrounds (dark logo). */
  variant?: "light" | "dark";
  showSubtitle?: boolean;
  subtitle?: string;
  href?: string;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
};

const LOGO_WIDTH = 320;
const LOGO_HEIGHT = 56;

const sizeClasses = {
  sm: "h-7",
  md: "h-9 sm:h-10",
  lg: "h-11 sm:h-12",
  xl: "h-14",
};

export default function BrandLogo({
  variant = "light",
  showSubtitle = false,
  subtitle = "Transport Management",
  href,
  className,
  size = "md",
}: BrandLogoProps) {
  const src = variant === "dark" ? "/brand/logo-dark.svg" : "/brand/logo-light.svg";

  const content = (
    <div className={cn("flex shrink-0 flex-col", className)}>
      {/* Native img preserves crisp logo aspect ratio across sidebars and shells */}
      <img
        src={src}
        alt={APP_NAME}
        width={LOGO_WIDTH}
        height={LOGO_HEIGHT}
        className={cn("block w-auto max-w-full shrink-0 object-contain object-left", sizeClasses[size])}
      />
      {showSubtitle && (
        <p
          className={cn(
            "text-xs mt-0.5",
            variant === "dark" ? "text-white/70" : "text-muted-foreground"
          )}
        >
          {subtitle}
        </p>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="inline-flex shrink-0">
        {content}
      </Link>
    );
  }

  return content;
}
