"use client";

import * as React from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster({ theme = "light", className, ...props }: ToasterProps) {
  return (
    <Sonner
      theme={theme}
      richColors
      closeButton
      position="bottom-right"
      className={className}
      style={{ zIndex: 10050 }}
      toastOptions={{
        classNames: {
          toast:
            "rounded-xl border border-border bg-popover text-popover-foreground shadow-xl font-sans text-xs",
          title: "font-bold text-xs",
          description: "text-[11px] opacity-90",
          actionButton: "rounded-lg bg-primary text-primary-foreground text-[11px] font-semibold",
          cancelButton: "rounded-lg bg-secondary text-secondary-foreground text-[11px] font-semibold",
          closeButton: "border border-border bg-card text-muted-foreground hover:text-foreground",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
