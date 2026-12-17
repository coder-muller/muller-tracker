import * as React from "react"

type Theme = "dark" | "light" | "system"
type ResolvedTheme = "dark" | "light"

type ThemeProviderProps = {
  children: React.ReactNode
}

type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme) => void
}

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"
const THEME_VALUES: ReadonlySet<string> = new Set<Theme>([
  "dark",
  "light",
  "system",
])

const ThemeProviderContext = React.createContext<
  ThemeProviderState | undefined
>(undefined)

function isTheme(value: string | null): value is Theme {
  if (value === null) {
    return false
  }

  return THEME_VALUES.has(value)
}

/** Storage can be blocked (privacy modes, embeds): never let it crash. */
function readStoredTheme(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStoredTheme(key: string, value: Theme) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The theme still changes for this session.
  }
}

function isThemeStorage(area: Storage | null) {
  try {
    return area === localStorage
  } catch {
    return false
  }
}

function getSystemTheme(): ResolvedTheme {
  if (window.matchMedia(COLOR_SCHEME_QUERY).matches) {
    return "dark"
  }

  return "light"
}

/** The header background (`--card`) per theme, as sRGB for the browser chrome. */
const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#ffffff",
  dark: "#101010",
}

/**
 * index.html ships one theme-color tag per OS scheme. A theme picked by hand
 * can disagree with the OS, so then both tags answer for the chosen theme
 * (media "all"); "system" gives each tag back its own scheme.
 */
function syncThemeColor(theme: Theme, resolvedTheme: ResolvedTheme) {
  const tags = document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"][data-scheme]'
  )

  for (const tag of tags) {
    const scheme = tag.dataset.scheme === "dark" ? "dark" : "light"

    if (theme === "system") {
      tag.media = `(prefers-color-scheme: ${scheme})`
      tag.content = THEME_COLORS[scheme]
    } else {
      tag.media = "all"
      tag.content = THEME_COLORS[resolvedTheme]
    }
  }
}

function disableTransitionsTemporarily() {
  const style = document.createElement("style")
  style.appendChild(
    document.createTextNode(
      "*,*::before,*::after{-webkit-transition:none!important;transition:none!important}"
    )
  )
  document.head.appendChild(style)

  return () => {
    window.getComputedStyle(document.body)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        style.remove()
      })
    })
  }
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  if (target.isContentEditable) {
    return true
  }

  const editableParent = target.closest(
    "input, textarea, select, [contenteditable='true']"
  )
  if (editableParent) {
    return true
  }

  return false
}

const DEFAULT_THEME: Theme = "system"
const STORAGE_KEY = "theme"

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  const [theme, setThemeState] = React.useState<Theme>(() => {
    const storedTheme = readStoredTheme(STORAGE_KEY)
    if (isTheme(storedTheme)) {
      return storedTheme
    }

    return DEFAULT_THEME
  })

  const setTheme = React.useCallback((nextTheme: Theme) => {
    writeStoredTheme(STORAGE_KEY, nextTheme)
    setThemeState(nextTheme)
  }, [])

  const applyTheme = React.useCallback((nextTheme: Theme) => {
    const root = document.documentElement
    const resolvedTheme = nextTheme === "system" ? getSystemTheme() : nextTheme
    const restoreTransitions = disableTransitionsTemporarily()

    root.classList.remove("light", "dark")
    root.classList.add(resolvedTheme)
    syncThemeColor(nextTheme, resolvedTheme)

    if (restoreTransitions) {
      restoreTransitions()
    }
  }, [])

  React.useEffect(() => {
    applyTheme(theme)

    if (theme !== "system") {
      return undefined
    }

    const mediaQuery = window.matchMedia(COLOR_SCHEME_QUERY)
    const handleChange = () => {
      applyTheme("system")
    }

    mediaQuery.addEventListener("change", handleChange)

    return () => {
      mediaQuery.removeEventListener("change", handleChange)
    }
  }, [theme, applyTheme])

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return
      }

      // Alt/Option+D only: a bare "D" is left free for the app's own shortcuts.
      // `code`, not `key`: Option+D types "∂" on a Mac keyboard.
      if (
        !event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.code !== "KeyD"
      ) {
        return
      }

      if (isEditableTarget(event.target)) {
        return
      }

      event.preventDefault()

      setThemeState((currentTheme) => {
        const nextTheme =
          currentTheme === "dark"
            ? "light"
            : currentTheme === "light"
              ? "dark"
              : getSystemTheme() === "dark"
                ? "light"
                : "dark"

        writeStoredTheme(STORAGE_KEY, nextTheme)
        return nextTheme
      })
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [])

  React.useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (!isThemeStorage(event.storageArea)) {
        return
      }

      if (event.key !== STORAGE_KEY) {
        return
      }

      if (isTheme(event.newValue)) {
        setThemeState(event.newValue)
        return
      }

      setThemeState(DEFAULT_THEME)
    }

    window.addEventListener("storage", handleStorageChange)

    return () => {
      window.removeEventListener("storage", handleStorageChange)
    }
  }, [])

  const value = React.useMemo(
    () => ({
      theme,
      setTheme,
    }),
    [theme, setTheme]
  )

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => {
  const context = React.useContext(ThemeProviderContext)

  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider")
  }

  return context
}
