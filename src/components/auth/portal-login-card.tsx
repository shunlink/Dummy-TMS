"use client";

import type { LucideIcon } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

type PortalLoginCardProps = {
  icon: LucideIcon;
  iconClassName: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
  className?: string;
};

export default function PortalLoginCard({
  icon: Icon,
  iconClassName,
  title,
  subtitle,
  children,
  className,
}: PortalLoginCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "w-full max-w-[440px] rounded-2xl border border-slate-200/80 bg-white shadow-[0_8px_40px_rgba(15,23,42,0.08)] p-8 sm:p-9 relative",
        className
      )}
    >
      <motion.div 
        className="absolute -inset-px rounded-2xl border border-[#F5D33C]/0"
        animate={{ borderColor: ["rgba(245,211,60,0)", "rgba(245,211,60,0.3)", "rgba(245,211,60,0)"] }}
        transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
        style={{ pointerEvents: "none" }}
      />
      <div className="flex gap-4 items-start mb-8 relative z-10">
        <div
          className={cn(
            "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl",
            iconClassName
          )}
        >
          <Icon className="h-6 w-6" strokeWidth={2} />
        </div>
        <div>
          <h1 className="font-heading text-2xl font-bold text-slate-900 tracking-tight">{title}</h1>
          <p className="text-sm text-slate-500 mt-1 leading-relaxed">{subtitle}</p>
        </div>
      </div>
      <div className="relative z-10">
        {children}
      </div>
    </motion.div>
  );
}
