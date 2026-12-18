export function printParams(query) {
  const params = new URLSearchParams()
  for (const [key, raw] of Object.entries(query ?? {})) {
    const value = Array.isArray(raw) ? raw[0] : raw
    if (typeof value === 'string') params.set(key, value)
  }
  return params
}

export function printError(error) {
  const {code, message, details, hint, stage} = error ?? {}
  return {stage, code, message: message ?? String(error), details, hint}
}

export function printArguments({country, currency, filters}, countries, offset) {
  return {
    _country: country,
    _currency: currency,
    _countries: [...new Set(countries.map(code => code.trim().toUpperCase()).filter(Boolean))].sort(),
    _offset: offset,
    _filters: Object.fromEntries(Object.entries(filters).sort(([a], [b]) => a.localeCompare(b))),
  }
}

export function printWindow(index, offset, size) {
  return {...index, items:index.items.slice(offset, offset + size)}
}

export async function readPrintStage(stage, read) {
  const started = Date.now()
  for (let attempt = 0; ; attempt++) {
    try {
      return await read()
    } catch (cause) {
      const error = Object.assign(new Error(cause?.message ?? String(cause), {cause}), printError(cause), {stage})
      const transient = /^(57014|08...|40001|40P01|53300|57P0[123]|PGRST003|ECONNRESET|ETIMEDOUT)$/.test(error.code)
        || [429, 502, 503, 504].includes(cause?.status)
        || /fetch failed|network error|timed? ?out|aborterror|gateway timeout/i.test(error.message)
      // A local deadline has already consumed the cold-read budget.
      const rpc = stage === 'print_collection_page' || stage === 'wall_collection_page'
      // WallSpace allows 20s. A database cancellation around 8s can still
      // recover inside its shared 15s budget, leaving time for hydration.
      // Supabase can cancel a cold catalog scan around 10s. Only retry
      // that specific late failure, leaving at least 4s of the 16s deadline.
      const catalogTimeout = stage === 'print_collection_page' &&
        error.code === '57014' && /statement timeout/i.test(error.message)
      const cutoff = catalogTimeout ? 11500 : stage === 'wall_collection_page' ? 10500 : 6000
      if (attempt || !transient || (rpc &&
        (Date.now() - started >= cutoff || /TimeoutError|AbortError/i.test(error.message)))) throw error
      console.warn('[prints] Retrying', printError(error))
      await new Promise(resolve => setTimeout(resolve, 125 + Math.random() * 175))
    }
  }
}
