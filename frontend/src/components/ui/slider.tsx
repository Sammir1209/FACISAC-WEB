"use client";

import * as React from "react";
import { Slider as SliderPrimitive } from "radix-ui";
import { cn } from "@/lib/cn";

export interface SliderProps
  extends React.ComponentProps<typeof SliderPrimitive.Root> {
  formatValue?: (value: number) => string;
  showValue?: boolean;
  ref?: React.Ref<React.ComponentRef<typeof SliderPrimitive.Root>>;
}

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  step = 1,
  formatValue,
  showValue = false,
  ref,
  ...props
}: SliderProps) {
  const activeValues = React.useMemo(() => {
    if (Array.isArray(value)) return value;
    if (Array.isArray(defaultValue)) return defaultValue;
    return [min];
  }, [value, defaultValue, min]);

  return (
    <div className="w-full space-y-1.5">
      {showValue && activeValues.length > 0 && (
        <div className="flex items-center justify-end text-[11px] font-mono font-bold text-foreground tabular-nums">
          {formatValue ? formatValue(activeValues[0]) : activeValues[0]}
        </div>
      )}
      <SliderPrimitive.Root
        ref={ref}
        data-slot="slider"
        min={min}
        max={max}
        step={step}
        value={value}
        defaultValue={defaultValue}
        className={cn(
          "relative flex w-full touch-none select-none items-center py-1.5 data-[disabled]:opacity-50",
          className
        )}
        {...props}
      >
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="relative h-2 w-full grow overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
        >
          <SliderPrimitive.Range
            data-slot="slider-range"
            className="absolute h-full bg-[#0B2B5E] dark:bg-sky-500"
          />
        </SliderPrimitive.Track>
        {activeValues.map((_, index) => (
          <SliderPrimitive.Thumb
            key={index}
            data-slot="slider-thumb"
            aria-label={props["aria-label"]}
            className="block h-5 w-5 rounded-full border-2 border-[#0B2B5E] dark:border-sky-400 bg-white dark:bg-slate-950 shadow-sm transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 cursor-grab active:cursor-grabbing"
          />
        ))}
      </SliderPrimitive.Root>
    </div>
  );
}

export { Slider };
