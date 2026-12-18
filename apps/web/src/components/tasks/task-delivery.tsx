import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { IconChevronDown } from "@tabler/icons-react"

import { AgentAvatar } from "@/components/agents/agent-avatar"
import { ImageViewer } from "@/components/tasks/image-viewer"
import { Markdown } from "@/components/tasks/markdown"
import {
  chooseOpen,
  defaultOpen,
  deliveredWhen,
  deliverySummary,
  roundDate,
  roundLabel,
  useChosenOpen,
} from "@/lib/tasks/delivery"
import { relativeTime } from "@/lib/tasks/format"
import type {
  Delivery,
  DeliveryImage,
  EarlierDelivery,
  TaskStatus,
} from "@/lib/tasks/shared"

import "./task-delivery.css"

const CheckIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" aria-hidden>
    <path
      d="M3.5 8.4l3 3l6 -6.6"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

const OpenCircleIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" aria-hidden>
    <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

/** Whether the strip scrolls further either way, kept in step with its size and position. */
function useScrollEdges(track: React.RefObject<HTMLUListElement | null>) {
  const [edges, setEdges] = useState({ prev: false, next: false })
  const sync = useCallback(() => {
    const element = track.current
    if (!element) return
    const max = element.scrollWidth - element.clientWidth
    const prev = element.scrollLeft >= 4
    const next = element.scrollLeft <= max - 4
    setEdges((current) =>
      current.prev === prev && current.next === next ? current : { prev, next }
    )
  }, [track])

  useEffect(() => {
    const element = track.current
    if (!element) return undefined
    // An observer reports once as it starts, so the first reading needs no call of its own.
    const observer = new ResizeObserver(sync)
    const watch = () => {
      observer.disconnect()
      observer.observe(element)
      // The pictures load after the first paint and change the strip's width.
      for (const child of element.children) observer.observe(child)
    }
    watch()
    // Images that arrive live add children: watch them too, and measure again.
    const mutations = new MutationObserver(watch)
    mutations.observe(element, { childList: true })
    return () => {
      observer.disconnect()
      mutations.disconnect()
    }
  }, [track, sync])

  return { edges, sync }
}

function Carousel({
  images,
  onOpen,
}: {
  images: readonly DeliveryImage[]
  onOpen: (index: number) => void
}) {
  const track = useRef<HTMLUListElement>(null)
  const { edges, sync } = useScrollEdges(track)

  const slide = (direction: 1 | -1) => {
    const element = track.current
    if (!element) return
    const items = [...element.children].filter(
      (child): child is HTMLElement => child instanceof HTMLElement
    )
    const pad =
      Number.parseFloat(getComputedStyle(element).scrollPaddingLeft) || 0
    const current = element.scrollLeft + pad
    const target =
      direction > 0
        ? items.find((item) => item.offsetLeft > current + 4)
        : items.findLast((item) => item.offsetLeft < current - 4)
    element.scrollTo({
      left: target
        ? target.offsetLeft - pad
        : direction > 0
          ? element.scrollWidth
          : 0,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    })
  }

  return (
    <div className="dlv-car">
      <button
        type="button"
        className="dlv-nav"
        data-dir="prev"
        aria-label="Imagens anteriores"
        hidden={!edges.prev}
        onClick={() => slide(-1)}
      >
        <IconChevronDown aria-hidden />
      </button>
      <ul
        ref={track}
        className="dlv-track"
        aria-label="Imagens da entrega"
        onScroll={sync}
      >
        {images.map((image, index) => (
          <li key={image.id} className="dlv-item">
            <button
              type="button"
              className="dlv-shot"
              data-shot-index={index}
              style={{ aspectRatio: `${image.width} / ${image.height}` }}
              aria-label={`Ampliar: ${image.caption || `imagem ${index + 1}`}`}
              onClick={() => onOpen(index)}
            >
              <img
                src={image.url}
                alt={image.caption}
                width={image.width}
                height={image.height}
                loading={index < 2 ? "eager" : "lazy"}
                decoding="async"
                draggable={false}
              />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="dlv-nav"
        data-dir="next"
        aria-label="Próximas imagens"
        hidden={!edges.next}
        onClick={() => slide(1)}
      >
        <IconChevronDown aria-hidden />
      </button>
    </div>
  )
}

/** A line of text where `code` between backticks reads as code. */
function InlineText({ text }: { text: string }) {
  const nodes: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(/`([^`\n]+)`/g)) {
    const at = match.index ?? 0
    if (at > last) nodes.push(text.slice(last, at))
    // Where it starts in the line: unique, and stable while the text is.
    nodes.push(
      <code key={at} className="dlv-code">
        {match[1]}
      </code>
    )
    last = at + match[0].length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

/** Keys for lines that may repeat: the text, and which time it is seen. */
function keyed(items: readonly string[]) {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const times = (seen.get(item) ?? 0) + 1
    seen.set(item, times)
    return { item, key: `${item}#${times}` }
  })
}

function Verification({
  verified,
  notVerified,
}: {
  verified: readonly string[]
  notVerified: readonly string[]
}) {
  if (verified.length === 0 && notVerified.length === 0) return null
  return (
    <>
      <div className="dlv-checks-h">Verificação</div>
      <ul className="dlv-checks">
        {keyed(verified).map(({ item, key }) => (
          <li key={`v:${key}`} data-verified="true">
            <CheckIcon />
            <span>
              <span className="sr-only">Verificado: </span>
              <InlineText text={item} />
            </span>
          </li>
        ))}
        {keyed(notVerified).map(({ item, key }) => (
          <li key={`n:${key}`} data-verified="false">
            <OpenCircleIcon />
            <span>
              <span className="sr-only">Não verificado: </span>
              <InlineText text={item} />
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

/** An earlier round, closed: when it was handed in and how the person answered it. */
function EarlierRound({ round }: { round: EarlierDelivery }) {
  return (
    <details className="dlv-prev">
      <summary>
        <IconChevronDown aria-hidden />
        {roundLabel(round.round)}, {roundDate(round.createdAt)}
        {round.returnedAt ? ", devolvida" : ""}
      </summary>
      {round.returnComment ? (
        <blockquote className="dlv-quote">{round.returnComment}</blockquote>
      ) : (
        <p className="dlv-quote-none">
          {round.returnedAt
            ? "Devolvida sem comentário."
            : "Sem resposta registrada."}
        </p>
      )}
    </details>
  )
}

/**
 * What the agent handed in with its request for review: what changed, the
 * screenshots, and what it checked. A card you open and close in place; open
 * while the task waits for review, closed once it is decided (until the person
 * chooses otherwise, which this browser remembers).
 */
export const TaskDelivery = memo(function TaskDelivery({
  delivery,
  earlier,
  status,
  arrive,
}: {
  delivery: Delivery
  earlier: readonly EarlierDelivery[]
  status: TaskStatus
  /** Plays the arrival once: the task flipped to review while it was on screen. */
  arrive: boolean
}) {
  const chosen = useChosenOpen(delivery.id)
  const open = chosen ?? defaultOpen(status)
  const bodyId = useId()
  const [viewing, setViewing] = useState<number | null>(null)
  const card = useRef<HTMLElement>(null)
  const count = delivery.images.length

  const closeViewer = (index: number) => {
    setViewing(null)
    // Back to the thumbnail that was showing, scrolled into view first.
    const thumb = card.current?.querySelector<HTMLElement>(
      `[data-shot-index="${index}"]`
    )
    thumb?.scrollIntoView({ block: "nearest", inline: "nearest" })
    thumb?.focus({ preventScroll: true })
  }

  return (
    <div className="dlv">
      <section
        ref={card}
        className="dlv-card"
        aria-label="Entrega"
        data-open={open ? "" : undefined}
        data-arrive={arrive ? "" : undefined}
      >
        <button
          type="button"
          className="dlv-head"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => chooseOpen(delivery.id, !open)}
        >
          <span className="dlv-agent">
            <AgentAvatar
              name={delivery.agentName}
              avatar={delivery.agentAvatar}
              size={22}
            />
          </span>
          <span className="dlv-title">
            <b>{delivery.agentName}</b>
            <span>
              entregou para revisão,{" "}
              {deliveredWhen(relativeTime(delivery.createdAt))}
            </span>
          </span>
          <span className="dlv-sum" aria-hidden={open}>
            {deliverySummary(delivery.summary, count)}
          </span>
          {delivery.round > 1 ? (
            <span className="dlv-round">{roundLabel(delivery.round)}</span>
          ) : null}
          <span className="dlv-chev">
            <IconChevronDown aria-hidden />
          </span>
        </button>

        <div className="dlv-wrap" id={bodyId}>
          <div>
            <div className="dlv-body" inert={!open}>
              <Markdown
                source={delivery.summary}
                className="dlv-changes text-foreground/90"
              />
              {count > 0 ? (
                <Carousel images={delivery.images} onOpen={setViewing} />
              ) : null}
              <Verification
                verified={delivery.verified}
                notVerified={delivery.notVerified}
              />
              {delivery.notes ? (
                <Markdown source={delivery.notes} className="dlv-notes" />
              ) : null}
              {[...earlier].toReversed().map((round) => (
                <EarlierRound key={round.id} round={round} />
              ))}
            </div>
          </div>
        </div>
      </section>

      {viewing !== null ? (
        <ImageViewer
          images={delivery.images}
          index={viewing}
          onIndexChange={setViewing}
          onClose={closeViewer}
        />
      ) : null}
    </div>
  )
})
