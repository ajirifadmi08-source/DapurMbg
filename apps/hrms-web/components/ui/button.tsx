import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "default" | "primary" | "ghost";

export function Button({
  className,
  variant = "default",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      className={cn(
        "inline-flex h-9 items-center justify-center gap-2 rounded-[12px] border px-3 text-sm font-semibold transition",
        "border-black/10 bg-white/70 hover:bg-white/90 active:translate-y-[1px]",
        "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-magenta/20",
        variant === "primary" &&
          "border-transparent bg-gradient-to-br from-primary to-magenta text-white shadow-[0_14px_34px_rgba(200,30,30,.18)] hover:shadow-[0_18px_44px_rgba(200,30,30,.22)]",
        variant === "ghost" && "border-transparent bg-transparent hover:bg-white/50",
        className,
      )}
      {...props}
    />
  );
}

