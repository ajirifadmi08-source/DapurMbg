import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-9 w-full rounded-[12px] border border-black/10 bg-white/70 px-3 text-sm outline-none transition",
        "placeholder:text-black/45 focus:ring-4 focus:ring-magenta/20 focus:border-magenta/70",
        className,
      )}
      {...props}
    />
  );
}

