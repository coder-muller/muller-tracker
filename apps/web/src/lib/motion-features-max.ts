/**
 * Motion's layout and drag features as their own module, so the sidebar can
 * load them after first paint: `<LazyMotion features={loadMaxFeatures}>`.
 */
import { domMax } from "motion/react"

export default domMax
