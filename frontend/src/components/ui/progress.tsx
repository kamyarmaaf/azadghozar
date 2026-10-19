"use client"

import * as React from "react"
import * as ProgressPrimitive from "@radix-ui/react-progress"

import { cn } from "@/lib/utils"

function Progress({
  className,
  value,
  max = 100,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  return (
    <ProgressPrimitive.Root
      value={value}
      max={max}
      data-slot="progress"
      className={cn(
        "bg-primary/20 relative h-2 w-full overflow-hidden rounded-full",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="bg-primary absolute inset-y-0 start-0 h-full transition-[width] motion-reduce:transition-none"
        style={{ width: `${Math.min(100, Math.max(0, ((value || 0) / (max > 0 ? max : 100)) * 100))}%` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
