export function isGoogleTagManagerContainerId(value: unknown): value is string {
  return typeof value === 'string' && /^GTM-[A-Z0-9]+$/.test(value)
}
