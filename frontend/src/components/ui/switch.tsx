"use client";

import * as React from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "@/lib/cn";

export interface SwitchProps
  extends React.ComponentProps<typeof SwitchPrimitive.Root> {
  variant?: "default" | "danger" | "success";
  size?: "sm" | "md";
  ref?: React.Ref<React.ComponentRef<typeof SwitchPrimitive.Root>>;
}

function Switch({
  className,
  variant = "default",
  size = "md",
  ref,
  ...props
}: SwitchProps) {
  const checkedBg =
    variant === "danger"
      ? "data-[state=checked]:bg-rose-600 dark:data-[state=checked]:bg-rose-500"
      : variant === "success"
      ? "data-[state=checked]:bg-emerald-600 dark:data-[state=checked]:bg-emerald-500"
      : "data-[state=checked]:bg-[#0B2B5E] dark:data-[state=checked]:bg-sky-500";

  return (
    <SwitchPrimitive.Root
      ref={ref}
      data-slot="switch"
      className={cn(
        "peer inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors shadow-inner focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=unchecked]:bg-slate-300 dark:data-[state=unchecked]:bg-slate-700",
        size === "sm" ? "h-5 w-9" : "h-6 w-11",
        checkedBg,
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block rounded-full bg-white shadow-sm ring-0 transition-transform",
          size === "sm"
            ? "h-4 w-4 data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0"
            : "h-5 w-5 data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0"
        )}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
