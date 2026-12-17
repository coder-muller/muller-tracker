import { useId, type ComponentProps } from "react"
import type { MarkPalette, MarkShape } from "api/workspaces-shared"

import { cn } from "@workspace/ui/lib/utils"

/**
 * A workspace's mark, drawn instead of uploaded: one shape and one palette.
 * Stored as two short keys, so it renders crisp at any size (the 20px tile
 * in the header, the 64px preview in onboarding) and never needs storage.
 */

type Ok = readonly [l: number, c: number, h: number]

const ok = ([l, c, h]: Ok) => `oklch(${l} ${c} ${h})`

/** Six steps per palette, ordered so neighbours sit next to each other. */
export const PALETTES = {
  espectro: {
    label: "Espectro",
    steps: [
      [0.68, 0.19, 22],
      [0.75, 0.17, 55],
      [0.84, 0.16, 90],
      [0.72, 0.17, 150],
      [0.7, 0.13, 220],
      [0.6, 0.18, 280],
    ],
  },
  brasa: {
    label: "Brasa",
    steps: [
      [0.6, 0.2, 27],
      [0.66, 0.19, 38],
      [0.72, 0.17, 50],
      [0.78, 0.16, 65],
      [0.84, 0.15, 82],
      [0.69, 0.18, 45],
    ],
  },
  coral: {
    label: "Coral",
    steps: [
      [0.55, 0.19, 5],
      [0.62, 0.19, 15],
      [0.69, 0.17, 25],
      [0.76, 0.14, 35],
      [0.83, 0.11, 50],
      [0.65, 0.18, 18],
    ],
  },
  ametista: {
    label: "Ametista",
    steps: [
      [0.5, 0.2, 290],
      [0.58, 0.2, 305],
      [0.65, 0.19, 322],
      [0.7, 0.18, 340],
      [0.76, 0.15, 355],
      [0.62, 0.19, 315],
    ],
  },
  oceano: {
    label: "Oceano",
    steps: [
      [0.5, 0.16, 262],
      [0.58, 0.15, 248],
      [0.66, 0.13, 232],
      [0.74, 0.11, 215],
      [0.8, 0.1, 198],
      [0.62, 0.14, 240],
    ],
  },
  petroleo: {
    label: "Petróleo",
    steps: [
      [0.5, 0.1, 215],
      [0.58, 0.11, 205],
      [0.66, 0.12, 192],
      [0.74, 0.12, 180],
      [0.82, 0.12, 168],
      [0.62, 0.11, 198],
    ],
  },
  mata: {
    label: "Mata",
    steps: [
      [0.52, 0.13, 160],
      [0.6, 0.15, 150],
      [0.68, 0.16, 140],
      [0.76, 0.16, 128],
      [0.84, 0.15, 115],
      [0.64, 0.15, 145],
    ],
  },
  cobre: {
    label: "Cobre",
    steps: [
      [0.45, 0.08, 40],
      [0.53, 0.1, 45],
      [0.61, 0.11, 52],
      [0.7, 0.1, 62],
      [0.8, 0.08, 75],
      [0.58, 0.1, 48],
    ],
  },
  aco: {
    label: "Aço",
    steps: [
      [0.4, 0.035, 255],
      [0.49, 0.035, 250],
      [0.58, 0.03, 245],
      [0.67, 0.025, 240],
      [0.78, 0.02, 235],
      [0.54, 0.035, 248],
    ],
  },
  grafite: {
    label: "Grafite",
    steps: [
      [0.32, 0, 0],
      [0.42, 0, 0],
      [0.52, 0, 0],
      [0.62, 0, 0],
      [0.74, 0, 0],
      [0.47, 0, 0],
    ],
  },
} as const satisfies Record<
  MarkPalette,
  { label: string; steps: readonly Ok[] }
>

export const SHAPES = {
  grade: "Grade",
  anel: "Anel",
  petalas: "Pétalas",
  barras: "Barras",
  orbita: "Órbita",
  inicial: "Inicial",
  porca: "Porca",
  engrenagem: "Engrenagem",
  helice: "Hélice",
  medidor: "Medidor",
  faixas: "Faixas",
  degraus: "Degraus",
  losango: "Losango",
  elos: "Elos",
} as const satisfies Record<MarkShape, string>

export type Mark = { shape: MarkShape; palette: MarkPalette }

/** "Anel · Espectro": how a mark is named in words. */
export function markLabel(mark: Mark) {
  return `${SHAPES[mark.shape]} · ${PALETTES[mark.palette].label}`
}

// Keys come from the tables above (typed by the server's lists): a runtime
// import of `api/workspaces-shared` would drag the access-control code into
// every page that only draws a mark.
export const PALETTE_KEYS = Object.keys(PALETTES).filter(isPalette)
export const SHAPE_KEYS = Object.keys(SHAPES).filter(isShape)

function isPalette(key: string): key is MarkPalette {
  return Object.hasOwn(PALETTES, key)
}

function isShape(key: string): key is MarkShape {
  return Object.hasOwn(SHAPES, key)
}

const colorsOf = (palette: MarkPalette) => PALETTES[palette].steps.map(ok)

/** Each palette's colour strings, built once: drawing a mark only looks them up. */
const PALETTE_COLORS: Record<MarkPalette, string[]> = {
  espectro: colorsOf("espectro"),
  brasa: colorsOf("brasa"),
  coral: colorsOf("coral"),
  ametista: colorsOf("ametista"),
  oceano: colorsOf("oceano"),
  petroleo: colorsOf("petroleo"),
  mata: colorsOf("mata"),
  cobre: colorsOf("cobre"),
  aco: colorsOf("aco"),
  grafite: colorsOf("grafite"),
}

function swatchOf(palette: MarkPalette) {
  const steps = PALETTE_COLORS[palette].slice(0, 5)
  return `conic-gradient(from 200deg, ${[...steps, steps[0]].join(", ")})`
}

/** Each palette as a conic swatch, for the colour picker. */
export const PALETTE_SWATCHES: Record<MarkPalette, string> = {
  espectro: swatchOf("espectro"),
  brasa: swatchOf("brasa"),
  coral: swatchOf("coral"),
  ametista: swatchOf("ametista"),
  oceano: swatchOf("oceano"),
  petroleo: swatchOf("petroleo"),
  mata: swatchOf("mata"),
  cobre: swatchOf("cobre"),
  aco: swatchOf("aco"),
  grafite: swatchOf("grafite"),
}

/** First letter of the first word that has one, for the "Inicial" shape. */
function initialOf(name: string) {
  const letter = name.trim().match(/\p{L}|\p{N}/u)?.[0]
  return (letter ?? "W").toLocaleUpperCase("pt-BR")
}

const C = 20

function point(r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const
}

function arc(r: number, from: number, to: number) {
  const [x0, y0] = point(r, from)
  const [x1, y1] = point(r, to)
  const large = to - from > 180 ? 1 : 0
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

function Shape({
  shape,
  colors,
  initial,
  gradientId,
}: {
  shape: MarkShape
  colors: string[]
  initial: string
  gradientId: string
}) {
  const at = (index: number) => colors[index % colors.length]

  switch (shape) {
    case "grade":
      return (
        <>
          {[0, 1, 2].flatMap((row) =>
            [0, 1, 2].map((col) => (
              <rect
                key={`${row}-${col}`}
                x={6 + col * 10}
                y={6 + row * 10}
                width={8}
                height={8}
                rx={2.4}
                style={{ fill: at(row + col) }}
              />
            ))
          )}
        </>
      )
    case "anel":
      return (
        <>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <path
              key={index}
              d={arc(11, index * 60 + 9, index * 60 + 51)}
              fill="none"
              strokeWidth={6.5}
              strokeLinecap="round"
              style={{ stroke: at(index) }}
            />
          ))}
          <circle cx={C} cy={C} r={3.6} style={{ fill: at(0) }} />
        </>
      )
    case "petalas":
      return (
        <>
          {[0, 1, 2, 3, 4, 5].map((index) => {
            const [x, y] = point(9.5, index * 60)
            return (
              <circle
                key={index}
                cx={x}
                cy={y}
                r={6.6}
                style={{ fill: at(index) }}
              />
            )
          })}
          <circle cx={C} cy={C} r={4.2} className="fill-card" />
        </>
      )
    case "barras":
      return (
        <>
          {[
            [6, 24],
            [12, 22],
            [6, 28],
            [10, 18],
          ].map(([x, width], index) => (
            <rect
              key={`${x}-${width}`}
              x={x}
              y={7 + index * 7}
              width={width}
              height={5.2}
              rx={2.6}
              style={{ fill: at(index) }}
            />
          ))}
        </>
      )
    case "orbita":
      return (
        <>
          <path
            d={arc(14, 20, 290)}
            fill="none"
            strokeWidth={3.6}
            strokeLinecap="round"
            style={{ stroke: at(0) }}
          />
          <path
            d={arc(9, 140, 420)}
            fill="none"
            strokeWidth={3.6}
            strokeLinecap="round"
            style={{ stroke: at(2) }}
          />
          <circle cx={C} cy={C} r={3.8} style={{ fill: at(4) }} />
        </>
      )
    case "inicial":
      return (
        <>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" style={{ stopColor: at(0) }} />
              <stop offset="1" style={{ stopColor: at(2) }} />
            </linearGradient>
          </defs>
          <rect
            x={4}
            y={4}
            width={32}
            height={32}
            rx={9}
            fill={`url(#${gradientId})`}
          />
          <text
            x={C}
            y={C}
            dy="0.35em"
            textAnchor="middle"
            className="fill-white font-display"
            style={{ fontSize: 19, fontWeight: 600 }}
          >
            {initial}
          </text>
        </>
      )
    case "porca": {
      const corners = [0, 1, 2, 3, 4, 5].map((index) =>
        point(13.5, index * 60 + 30)
      )
      return (
        <>
          {corners.map(([x, y], index) => {
            const [x1, y1] = corners[(index + 1) % 6]
            return (
              <path
                key={`${x}-${y}`}
                d={`M${C} ${C}L${x.toFixed(2)} ${y.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}Z`}
                strokeWidth={3}
                strokeLinejoin="round"
                style={{ fill: at(index), stroke: at(index) }}
              />
            )
          })}
          {corners.map(([x, y]) => (
            <line
              key={`${x}-${y}`}
              x1={C}
              y1={C}
              x2={x}
              y2={y}
              strokeWidth={1.6}
              className="stroke-card"
            />
          ))}
          <circle cx={C} cy={C} r={5.4} className="fill-card" />
        </>
      )
    }
    case "engrenagem":
      return (
        <>
          {[0, 1, 2, 3].map((index) => (
            <g key={index}>
              <path
                d={arc(9.6, index * 90 + 1.5, index * 90 + 88.5)}
                fill="none"
                strokeWidth={7.6}
                style={{ stroke: at(index) }}
              />
              {[22.5, 67.5].map((offset) => (
                <rect
                  key={offset}
                  x={C - 2.9}
                  y={C - 17.2}
                  width={5.8}
                  height={6}
                  rx={1.5}
                  transform={`rotate(${index * 90 + offset} ${C} ${C})`}
                  style={{ fill: at(index) }}
                />
              ))}
            </g>
          ))}
        </>
      )
    case "helice":
      return (
        <>
          {[0, 1, 2, 3].map((index) => {
            const [x, y] = point(14.5, index * 90 + 15)
            return (
              <path
                key={index}
                d={`M${C} ${C}L${x.toFixed(2)} ${y.toFixed(2)}A7.25 7.25 0 0 1 ${C} ${C}Z`}
                style={{ fill: at(index) }}
              />
            )
          })}
          <circle cx={C} cy={C} r={2.4} style={{ fill: at(4) }} />
        </>
      )
    case "medidor":
      return (
        <g transform="translate(0 3.5)">
          {[0, 1, 2, 3, 4].map((index) => (
            <path
              key={index}
              d={arc(13, -120 + index * 48 + 5, -120 + index * 48 + 43)}
              fill="none"
              strokeWidth={5}
              strokeLinecap="round"
              style={{ stroke: at(index) }}
            />
          ))}
          <path
            d={`M${C} ${C}L${point(8.5, 35)
              .map((v) => v.toFixed(2))
              .join(" ")}`}
            fill="none"
            strokeWidth={3.2}
            strokeLinecap="round"
            style={{ stroke: at(5) }}
          />
          <circle cx={C} cy={C} r={3.4} style={{ fill: at(5) }} />
        </g>
      )
    case "faixas":
      return (
        <>
          <defs>
            <clipPath id={gradientId}>
              <rect x={4} y={4} width={32} height={32} rx={9} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${gradientId})`}>
            <g transform={`rotate(45 ${C} ${C})`}>
              {[0, 1, 2, 3, 4, 5].map((index) => (
                <rect
                  key={index}
                  x={C - 22.6 + index * 7.54}
                  y={-10}
                  width={6.5}
                  height={60}
                  style={{ fill: at(index) }}
                />
              ))}
            </g>
          </g>
        </>
      )
    case "degraus":
      return (
        <>
          {[
            [0, 2],
            [1, 1],
            [1, 2],
            [2, 0],
            [2, 1],
            [2, 2],
          ].map(([col, row]) => (
            <rect
              key={`${col}-${row}`}
              x={6 + col * 10}
              y={6 + row * 10}
              width={8}
              height={8}
              rx={2.4}
              style={{ fill: at(col + row) }}
            />
          ))}
        </>
      )
    case "losango":
      return (
        <g transform={`rotate(45 ${C} ${C})`}>
          {[
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ].map(([col, row], index) => (
            <rect
              key={`${col}-${row}`}
              x={C - 10.6 + col * 11.2}
              y={C - 10.6 + row * 11.2}
              width={10}
              height={10}
              rx={2.8}
              style={{ fill: at([0, 1, 4, 2][index]) }}
            />
          ))}
        </g>
      )
    // The last shape is the fallback, so the switch always returns.
    case "elos":
    default:
      return (
        <>
          {[0, 1, 2].map((index) => {
            const [x, y] = point(5.8, index * 120)
            return (
              <circle
                key={index}
                cx={x}
                cy={y + 0.8}
                r={8.2}
                fill="none"
                strokeWidth={3.6}
                style={{ stroke: at(index * 2) }}
              />
            )
          })}
        </>
      )
  }
}

/** The bare drawing, no tile: fills its box. */
export function WorkspaceMark({
  mark,
  name,
  className,
  ...props
}: ComponentProps<"svg"> & { mark: Mark; name: string }) {
  const gradientId = useId()
  const colors = PALETTE_COLORS[mark.palette]

  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden
      className={cn("block", className)}
      {...props}
    >
      <Shape
        shape={mark.shape}
        colors={colors}
        initial={initialOf(name)}
        gradientId={gradientId}
      />
    </svg>
  )
}

/** A fresh mark for a workspace that does not exist yet: what it starts with. */
export function randomMark(): Mark {
  return {
    shape: SHAPE_KEYS[Math.floor(Math.random() * SHAPE_KEYS.length)] ?? "anel",
    palette:
      PALETTE_KEYS[Math.floor(Math.random() * PALETTE_KEYS.length)] ??
      "espectro",
  }
}

/** What draws when a workspace brings no mark (an old cache, a newer server). */
const FALLBACK_MARK: Mark = { shape: "anel", palette: "espectro" }

/** The mark a stored row names; anything missing or unknown draws the fallback. */
export function markFromRow(row: {
  markShape?: unknown
  markPalette?: unknown
}): Mark {
  return {
    shape:
      SHAPE_KEYS.find((key) => key === row.markShape) ?? FALLBACK_MARK.shape,
    palette:
      PALETTE_KEYS.find((key) => key === row.markPalette) ??
      FALLBACK_MARK.palette,
  }
}

/** Reads a mark off the wire's `mark` object, same fallback. */
export function markOrFallback(mark: Mark | null | undefined): Mark {
  return mark ?? FALLBACK_MARK
}
