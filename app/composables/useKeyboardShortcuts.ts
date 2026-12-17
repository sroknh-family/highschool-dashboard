function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement))
    return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function useShortcutModifier() {
  const isMac = ref(false)
  const modifierLabel = computed(() => (isMac.value ? '⌘' : 'Ctrl'))

  onMounted(() => {
    isMac.value = /Macintosh|Mac OS X/i.test(navigator.userAgent)
  })

  return {
    isMac,
    modifierLabel,
  }
}

export function useCommandShortcut(key: string, handler: () => void) {
  const normalizedKey = key.toLowerCase()

  function onKeyDown(event: KeyboardEvent) {
    if (event.key.toLowerCase() !== normalizedKey)
      return
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
      return
    if (isEditableTarget(event.target))
      return

    event.preventDefault()
    handler()
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown)
  })
}

export function useKeyChord(first: string, second: string, handler: () => void, timeoutMs = 750) {
  const firstKey = first.toLowerCase()
  const secondKey = second.toLowerCase()
  let awaitingSecond = false
  let resetTimer: ReturnType<typeof setTimeout> | undefined

  function clearChord() {
    awaitingSecond = false
    if (resetTimer) {
      clearTimeout(resetTimer)
      resetTimer = undefined
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      clearChord()
      return
    }
    if (isEditableTarget(event.target)) {
      clearChord()
      return
    }

    const pressed = event.key.toLowerCase()
    if (awaitingSecond) {
      clearChord()
      if (pressed === secondKey) {
        event.preventDefault()
        handler()
        return
      }
    }

    if (pressed === firstKey) {
      awaitingSecond = true
      resetTimer = setTimeout(clearChord, timeoutMs)
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown)
  })

  onBeforeUnmount(() => {
    clearChord()
    window.removeEventListener('keydown', onKeyDown)
  })
}
