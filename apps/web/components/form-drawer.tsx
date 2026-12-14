"use client"

import type { ComponentProps, ReactNode } from "react"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerVirtualKeyboardProvider,
} from "@workspace/ui/components/drawer"

const swipeDirections = { bottom: "down", right: "right", left: "left", top: "up" } as const
type PopupProps = ComponentProps<typeof DrawerContent>

type FormDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onClosed?: () => void
  title: string
  description: string
  direction?: keyof typeof swipeDirections
  pending: boolean
  dirty: boolean
  initialFocus?: PopupProps["initialFocus"]
  finalFocus?: PopupProps["finalFocus"]
  children: ReactNode
  footer: ReactNode
}

export function FormDrawer({
  open, onOpenChange, onClosed, title, description, direction = "bottom",
  pending, dirty, initialFocus = true, finalFocus, children, footer,
}: FormDrawerProps) {
  return (
    <Drawer
      open={open}
      modal
      showSwipeHandle={direction === "bottom"}
      swipeDirection={swipeDirections[direction]}
      disablePointerDismissal={pending || dirty}
      onOpenChange={(next, event) => {
        if (!next && (pending || (dirty && (event.reason === "swipe" || event.reason === "outside-press")))) {
          event.cancel()
          return
        }
        onOpenChange(next)
      }}
      onOpenChangeComplete={next => { if (!next) onClosed?.() }}
    >
      <DrawerVirtualKeyboardProvider>
        <DrawerContent
          data-workspace-popup
          data-base-ui-swipe-ignore={pending || dirty ? "" : undefined}
          initialFocus={initialFocus}
          finalFocus={finalFocus}
          aria-busy={pending}
          className="data-[swipe-axis=y]:[--drawer-content-max-height:min(90svh,40rem,calc(100dvh_-_var(--drawer-keyboard-inset,0px)))] data-[swipe-direction=down]:bottom-[var(--drawer-keyboard-inset,0px)] motion-reduce:transition-none"
        >
          <DrawerHeader className="mx-auto w-full max-w-lg px-5 pt-6 pb-1 text-left! sm:px-6">
            <DrawerTitle className="text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">{title}</DrawerTitle>
            <DrawerDescription className="mt-1 text-sm text-pretty">{description}</DrawerDescription>
          </DrawerHeader>
          <div className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto grid w-full max-w-lg gap-4 px-5 py-5 sm:px-6 @min-[28rem]:grid-cols-2 [&>*:not([data-form-half])]:col-span-full">
              {children}
            </div>
          </div>
          <DrawerFooter className="border-t border-border bg-popover p-0">
            <div className="mx-auto flex w-full max-w-lg flex-wrap justify-end gap-2 px-5 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:px-6">
              {footer}
            </div>
          </DrawerFooter>
        </DrawerContent>
      </DrawerVirtualKeyboardProvider>
    </Drawer>
  )
}
