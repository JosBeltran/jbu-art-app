// Welcome UI persistence is best-effort: embedded browsers may deny storage.
// Keep property access inside the guard; even window.localStorage can throw.
export function readPromoStorage(area, key) {
  try {
    if (typeof window === 'undefined') return null
    return window[area].getItem(key)
  } catch {
    return null
  }
}

export function writePromoStorage(area, key, value) {
  try {
    if (typeof window === 'undefined') return false
    window[area].setItem(key, value)
    return true
  } catch {
    return false
  }
}
