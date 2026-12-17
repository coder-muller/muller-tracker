import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { cn } from "cn"

/**
 * A single-thumb slider. The thumb carries the accessible name, and the
 * control is 44px tall on touch (36px with a mouse) so it is easy to grab
 * without making the track any thicker.
 */
function Slider({
  className,
  "aria-label": ariaLabel,
  "aria-valuetext": ariaValueText,
  ...props
}: SliderPrimitive.Root.Props<number> & {
  "aria-label"?: string
  "aria-valuetext"?: string
}) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      thumbAlignment="edge"
      className={cn("w-full data-disabled:opacity-50", className)}
      {...props}
    >
      <SliderPrimitive.Control
        data-slot="slider-control"
        className="group/slider flex h-11 w-full touch-none items-center select-none sm:h-9 data-disabled:cursor-not-allowed"
      >
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="relative h-1 w-full rounded-full bg-muted"
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="rounded-full bg-primary"
          />
          <SliderPrimitive.Thumb
            data-slot="slider-thumb"
            getAriaLabel={ariaLabel ? () => ariaLabel : undefined}
            getAriaValueText={ariaValueText ? () => ariaValueText : undefined}
            className="block size-4 rounded-full border border-primary bg-background shadow-xs ease-out outline-none after:absolute after:-inset-3 focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:transition-[scale,box-shadow] motion-safe:duration-150 motion-safe:data-dragging:scale-110"
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
