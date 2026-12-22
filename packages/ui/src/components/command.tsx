"use client"

import { Combobox } from "@base-ui/react/combobox"
import { cn } from "cn"

function CommandInput({ className, ...props }: Combobox.Input.Props) {
  return <Combobox.Input data-slot="command-input"
    className={cn("h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-sm", className)}
    {...props} />
}

function CommandItem({ className, ...props }: Combobox.Item.Props) {
  return <Combobox.Item data-slot="command-item"
    className={cn("flex min-h-10 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-sm text-foreground data-highlighted:bg-accent data-highlighted:text-accent-foreground", className)}
    {...props} />
}

export { Combobox as Command, CommandInput, CommandItem }
