import { LOCALE } from "@/lib/dates"

const countFormat = new Intl.NumberFormat(LOCALE)

/** A count the way people read it: "12.345". */
export function formatCount(value: number): string {
  return countFormat.format(value)
}
