"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import NavBadge from "@/components/nav-badge";
import type { NavGroup, NavItem } from "@/lib/nav-permissions";
import type { SidebarPendingCountKey } from "@/lib/sidebar-pending-keys";

type SidebarNavSectionProps = {
  group: NavGroup;
  icons: Record<string, React.ComponentType<{ className?: string }>>;
  badgeFor: (key?: SidebarPendingCountKey) => number;
  isActive: (href: string) => boolean;
  defaultOpen: boolean;
  onNavigate: () => void;
  fallbackIcon: React.ComponentType<{ className?: string }>;
};

function groupPendingTotal(
  items: NavItem[],
  badgeFor: (key?: SidebarPendingCountKey) => number
) {
  return items.reduce((sum, item) => sum + badgeFor(item.pendingCountKey), 0);
}

export default function SidebarNavSection({
  group,
  icons,
  badgeFor,
  isActive,
  defaultOpen,
  onNavigate,
  fallbackIcon,
}: SidebarNavSectionProps) {
  const panelId = useId();
  const groupActive = useMemo(() => group.items.some((item) => isActive(item.href)), [group.items, isActive]);
  const [open, setOpen] = useState(defaultOpen);
  const totalPending = groupPendingTotal(group.items, badgeFor);

  return (
    <div
      className={cn(
        "rounded-xl border transition-colors",
        open ? "border-neutral-800/90 bg-neutral-950/40" : "border-transparent"
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left transition-all",
          open
            ? "bg-neutral-900/90 text-white"
            : "text-neutral-300 hover:bg-neutral-900/70 hover:text-white",
          !open && groupActive && "ring-1 ring-[#F5D33C]/35 bg-neutral-900/50"
        )}
      >
        <span className="flex-1 text-[11px] font-bold uppercase tracking-[0.14em]">{group.title}</span>
        {!open && (
          <NavBadge
            count={totalPending}
            variant="sidebar"
            className="bg-[#F5D33C] text-gray-950 shadow-sm"
          />
        )}
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-neutral-500 transition-transform duration-200",
            open && "rotate-180 text-[#F5D33C]"
          )}
          aria-hidden
        />
      </button>

      <div
        id={panelId}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="overflow-hidden">
          <div className="space-y-0.5 pt-1 pb-2 pl-1.5">
            {group.items.map((item) => {
              const Icon = icons[item.href] ?? fallbackIcon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={cn(
                    "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all",
                    active
                      ? "bg-[#F5D33C] text-gray-950 font-bold shadow-sm"
                      : "text-neutral-300 hover:bg-neutral-900 hover:text-white font-medium"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-[18px] w-[18px] shrink-0 transition-colors",
                      active ? "text-gray-950" : "text-neutral-500 group-hover:text-white"
                    )}
                  />
                  <span className="truncate flex-1">{item.label}</span>
                  <NavBadge
                    count={badgeFor(item.pendingCountKey)}
                    variant="sidebar"
                    className={active ? "bg-gray-950 text-white" : undefined}
                  />
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}