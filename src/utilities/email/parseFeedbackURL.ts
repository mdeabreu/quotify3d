export function parseFeedbackURL(value?: string | null): string | undefined {
  const input = value?.trim()
  if (!input || !/^https?:\/\//i.test(input)) return undefined

  try {
    return new URL(input).href
  } catch {
    return undefined
  }
}
