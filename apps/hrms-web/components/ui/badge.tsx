import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "default" | "success" | "danger" | "muted";

export function Badge({
  className,
  variant = "default",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { variant?: Variant }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-extrabold",
        "border-black/10 bg-white/70 text-black/75",
        variant === "success" && "border-emerald-500/30 bg-emerald-50 text-emerald-700",
        variant === "danger" && "border-red-500/30 bg-red-50 text-red-700",
        variant === "muted" && "border-black/10 bg-black/5 text-black/55",
        className,
      )}
      {...props}
    />
  );
}

