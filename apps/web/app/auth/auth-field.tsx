import { useId, useState, type ComponentProps } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Input } from "@workspace/ui/components/input"
import { authInput } from "./auth-styles"

type FieldProps = ComponentProps<"input"> & { label: string; error?: string }

export function AuthField({ label, error, type = "text", ...props }: FieldProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="relative">
        <Input {...props} id={id} type={visible ? "text" : type} aria-invalid={!!error}
          aria-describedby={error ? id + "-error" : undefined}
          className={authInput + " h-12" + (type === "password" ? " pr-14" : "")} />
        {type === "password" && <button type="button" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible}
          onClick={() => setVisible(!visible)} className="absolute top-0.5 right-0.5 grid size-11 place-items-center rounded-[calc(var(--landing-evidence-radius)-2px)] text-muted-ink transition-colors hover:bg-wash hover:text-pine active:bg-mint aria-pressed:text-pine motion-reduce:transition-none">
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>}
      </div>
      {error && <p id={id + "-error"} className="text-sm text-red">{error}</p>}
    </div>
  )
}
