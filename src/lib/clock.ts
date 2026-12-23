/** ISO-string clock, injectable at call sites that need determinism (tests pass explicit times). */
export const nowIso = (): string => new Date().toISOString()

/** Local calendar date as YYYY-MM-DD (a UTC slice shows yesterday before 08:00 in UTC+8). */
export const todayLocalIso = (now: Date = new Date()): string => {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}
