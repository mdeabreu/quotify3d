'use client'

import { useEffect, useRef, useState } from 'react'

export function GuestProductAccess({ authorizeAction }: { authorizeAction: () => Promise<void> }) {
  const started = useRef(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    // Setting the server cookie also re-renders the quote with its purchase controls.
    void authorizeAction().catch(() => setFailed(true))
  }, [authorizeAction])

  return failed ? (
    <p role="alert">We couldn’t open this quote. Reload the link from your approval email.</p>
  ) : (
    <p role="status">Opening your approved quote…</p>
  )
}
