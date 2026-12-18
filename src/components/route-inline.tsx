import { Fragment } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

function splitRouteParts(route: string): string[] {
  const arrowParts = route
    .split(/\s*(?:→|->)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (arrowParts.length >= 2) return arrowParts;
  return route
    .split(/\s*(?:–|—| to )\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Renders `City → City` route labels with a crisp black arrow across portals and tables. */
export default function RouteInline({
  route,
  className,
  arrowClassName,
}: {
  route: string;
  className?: string;
  arrowClassName?: string;
}) {
  const parts = splitRouteParts(route);
  if (parts.length < 2) {
    return <span className={className}>{route}</span>;
  }
  return (
    <span className={cn("inline-flex max-w-full min-w-0 items-center gap-1.5", className)}>
      {parts.map((part, index) => (
        <Fragment key={`${index}-${part}`}>
          {index > 0 ? (
            <ArrowRight
              className={cn("size-[0.95em] shrink-0 text-black", arrowClassName)}
              strokeWidth={2.25}
              aria-hidden
            />
          ) : null}
          <span className="truncate">{part}</span>
        </Fragment>
      ))}
    </span>
  );
}
