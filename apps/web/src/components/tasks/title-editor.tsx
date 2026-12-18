import { useRef, useState, type Ref } from "react"

import { TITLE_MAX } from "@/lib/tasks/shared"

const TITLE_CLASS =
  "w-full font-display text-[22px] leading-[1.2] font-semibold tracking-[-0.015em] text-balance md:text-[26px]"

/**
 * The title, editable where it stands: click it, type, Enter or click away to
 * save (the list and the detail change at once), Esc to give up. It holds
 * the same size as the text, so editing never moves the page.
 */
export function TitleEditor({
  title,
  onSave,
  disabled,
  buttonRef,
}: {
  title: string
  onSave: (title: string) => void
  disabled?: boolean
  /** The title as a button, for whoever moves focus here on arrival. */
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(title)
  const cancelled = useRef(false)

  function finish() {
    setEditing(false)
    const next = value.trim()
    if (cancelled.current || !next || next === title) {
      cancelled.current = false
      return
    }
    onSave(next)
  }

  if (!editing) {
    return (
      <h1 className="m-0">
        <button
          ref={buttonRef}
          type="button"
          disabled={disabled}
          onClick={() => {
            setValue(title)
            setEditing(true)
          }}
          aria-label={`${title}. Editar o título`}
          className={`${TITLE_CLASS} -mx-2 block cursor-text rounded-lg px-2 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default disabled:hover:bg-transparent`}
        >
          {title}
        </button>
      </h1>
    )
  }

  return (
    <textarea
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person just chose to edit it
      autoFocus
      value={value}
      maxLength={TITLE_MAX}
      rows={1}
      aria-label="Título"
      enterKeyHint="done"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value.replaceAll("\n", " "))}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault()
          event.currentTarget.blur()
        } else if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          cancelled.current = true
          event.currentTarget.blur()
        }
      }}
      className={`${TITLE_CLASS} -mx-2 field-sizing-content resize-none rounded-lg bg-muted/50 px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50`}
    />
  )
}
