import { useState, type ReactNode } from "react"
import { IconX } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@workspace/ui/components/drawer"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { useIsMobile } from "@workspace/ui/hooks/use-mobile"
import { cn } from "@workspace/ui/lib/utils"

import {
  DESKTOP_SHEET_BASE,
  LIGHT_VEIL,
  PHONE_DRAWER_BASE,
} from "@/components/sheet-styles"

/** Same family as the export sheet: floating card, 440px wide. */
const DESKTOP_SHEET = cn(DESKTOP_SHEET_BASE, "data-[side=right]:sm:max-w-110")

const PHONE_DRAWER = cn(
  "[--drawer-content-height:92dvh] data-[swipe-axis=y]:[--drawer-content-max-height:92dvh]",
  PHONE_DRAWER_BASE
)

const ROUND_BUTTON =
  "absolute top-4 right-4 z-10 size-9 rounded-full text-muted-foreground hover:text-foreground pointer-coarse:size-11"

/**
 * A right sheet on a desktop, a near-full-height drawer on a phone. Which one
 * is decided when the panel opens and kept until it closes, so a rotation
 * cannot swap the container under the person's finger.
 */
export function SidePanelShell({
  open,
  onOpenChange,
  onClosed,
  finalFocus,
  initialFocus,
  title,
  description,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onClosed: () => void
  finalFocus: () => HTMLElement | null
  initialFocus: () => HTMLElement | boolean
  title: string
  description: string
  children: ReactNode
}) {
  const live = useIsMobile()
  const [snapshot, setSnapshot] = useState({ open, mobile: live })
  if (snapshot.open !== open) {
    setSnapshot({ open, mobile: open ? live : snapshot.mobile })
  }

  if (snapshot.mobile) {
    return (
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        onOpenChangeComplete={(next) => {
          if (!next) onClosed()
        }}
        showSwipeHandle
      >
        <DrawerContent
          className={PHONE_DRAWER}
          initialFocus={initialFocus}
          finalFocus={finalFocus}
        >
          <DrawerClose
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Fechar"
                className={ROUND_BUTTON}
              />
            }
          >
            <IconX aria-hidden />
          </DrawerClose>
          <DrawerTitle className="sr-only">{title}</DrawerTitle>
          <DrawerDescription className="sr-only">
            {description}
          </DrawerDescription>
          {children}
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed()
      }}
    >
      <SheetContent
        showCloseButton={false}
        overlayClassName={LIGHT_VEIL}
        className={DESKTOP_SHEET}
        initialFocus={initialFocus}
        finalFocus={finalFocus}
      >
        <SheetClose
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Fechar"
              className={ROUND_BUTTON}
            />
          }
        >
          <IconX aria-hidden />
        </SheetClose>
        <SheetTitle className="sr-only">{title}</SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  )
}
