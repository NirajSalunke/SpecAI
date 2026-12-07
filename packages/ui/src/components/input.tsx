import { Input as BaseInput } from "@base-ui/react/input"
import { cn } from "@workspace/ui/lib/utils"

export function Input({ className, ...props }: BaseInput.Props) {
  return <BaseInput data-slot="input" className={cn("w-full border bg-transparent disabled:opacity-50", className)} {...props} />
}
