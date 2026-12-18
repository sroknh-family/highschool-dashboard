export function useStudentDeviceIds(account: () => string | undefined, namespace: 'read-notices' | 'saved-documents') {
  const ids = ref<string[]>([])
  const key = computed(() => {
    const userId = account()
    return userId ? `class-manager:student:${namespace}:${userId}` : null
  })
  let loadedKey: string | null = null

  function load() {
    loadedKey = null
    ids.value = []
    if (!key.value)
      return
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key.value) || '[]')
      if (Array.isArray(value))
        ids.value = value.filter((id): id is string => typeof id === 'string').slice(0, 500)
      loadedKey = key.value
    }
    catch {
      // Recover from corrupt localStorage JSON so future updates persist cleanly.
      loadedKey = key.value
    }
  }

  onMounted(load)
  watch(key, () => {
    if (import.meta.client)
      load()
  })
  watch(ids, (value) => {
    if (!loadedKey || loadedKey !== key.value)
      return
    try {
      localStorage.setItem(loadedKey, JSON.stringify(value.slice(0, 500)))
    }
    catch {
      // Retain the current session's selection when storage is full.
    }
  })

  return ids
}
