"use client";

import * as React from "react";
import { Progress as ProgressPrimitive } from "radix-ui";
import { cn } from "@/lib/cn";

export interface ProgressProps
  extends React.ComponentProps<typeof ProgressPrimitive.Root> {
  indicatorClassName?: string;
  ref?: React.Ref<React.ComponentRef<typeof ProgressPrimitive.Root>>;
}

function Progress({
  className,
  value = 0,
  max = 100,
  indicatorClassName,
  ref,
  ...props
}: ProgressProps) {
  const safeMax = max && max > 0 ? max : 100;
  const numericValue = typeof value === "number" && Number.isFinite(value) ? value : 0;
  const pct = Math.min(100, Math.max(0, (numericValue / safeMax) * 100));

  return (
    <ProgressPrimitive.Root
      ref={ref}
      data-slot="progress"
      value={numericValue}
      max={safeMax}
      className={cn(
        "relative h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          "h-full w-full flex-1 bg-[#0B2B5E] dark:bg-sky-500 transition-transform duration-300 ease-out",
          indicatorClassName
        )}
        style={{ transform: `translateX(-${100 - pct}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
