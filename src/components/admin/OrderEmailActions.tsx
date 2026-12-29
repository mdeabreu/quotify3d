'use client'

import {
  Button,
  toast,
  useAuth,
  useConfig,
  useDocumentInfo,
  useFormModified,
  useFormProcessing,
  usePayloadAPI,
} from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { checkRole } from '@/access/utilities'
import type { Order, User } from '@/payload-types'

export function OrderEmailActions() {
  const { user } = useAuth<User>()
  const { data, id, hasSavePermission } = useDocumentInfo()
  const [attempt, setAttempt] = useState(0)

  if (!id || !hasSavePermission || !checkRole(['admin'], user)) return null
  return (
    <SavedOrderEmails
      key={`${id}-${data?.updatedAt}-${attempt}`}
      id={id}
      onAttempt={() => setAttempt((count) => count + 1)}
    />
  )
}

function SavedOrderEmails({ id, onAttempt }: { id: number | string; onAttempt: () => void }) {
  const {
    config: {
      routes: { api },
    },
  } = useConfig()
  const router = useRouter()
  const { data, setData } = useDocumentInfo()
  const modified = useFormModified()
  const processing = useFormProcessing()
  const [sending, startSending] = useTransition()
  const [{ data: order, isError, isLoading }] = usePayloadAPI(`${api}/orders/${id}`, {
    initialParams: {
      depth: 1,
      populate: { users: { email: true } },
      select: {
        customer: true,
        customerEmail: true,
        status: true,
        fulfillmentMethod: true,
        updatedAt: true,
        readyForPickup: true,
        readyForPickupAt: true,
        readyForPickupEmailSentAt: true,
        readyForPickupEmailLastSentAt: true,
        sendFeedbackEmail: true,
        feedbackEmailSentAt: true,
        feedbackEmailLastSentAt: true,
      },
    },
  })

  if (isLoading) return <p>Loading email history…</p>
  if (isError || !order?.updatedAt) return <p>Could not load email history. Reload this order.</p>
  const saved: Order = order
  const recipient =
    saved.customerEmail?.trim() ||
    (typeof saved.customer === 'object' && saved.customer?.email?.trim())
  const pickup = saved.fulfillmentMethod === 'pickup'
  const sendPickup = pickup && saved.status === 'processing'
  const sendFeedback = saved.status === 'processing' || saved.status === 'completed'
  const problem =
    modified || processing
      ? 'Save changes before sending an email.'
      : saved.updatedAt !== data?.updatedAt
        ? 'Reload this order before sending an email.'
        : !recipient
          ? 'A customer email is required.'
          : null

  function action(kind: 'pickup' | 'feedback', tried: boolean, lastSent?: string | null) {
    const resend = Boolean(lastSent)
    const label = resend
      ? `Resend ${kind} email`
      : tried
        ? `Retry ${kind} email`
        : kind === 'pickup'
          ? 'Mark ready and send'
          : 'Send feedback email'
    const allowed = kind === 'pickup' ? sendPickup : sendFeedback

    function send() {
      if (!allowed || problem || sending || !recipient) return
      if (resend && !window.confirm(`Resend the ${kind} email to ${recipient}?`)) return

      startSending(async () => {
        try {
          const response = await fetch(`${api}/orders/${id}/send-email`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kind, recipient, resend, updatedAt: saved.updatedAt }),
          })
          const result = await response.json()
          // A relationship drawer retains its own document revision across route refreshes.
          if (result.updatedAt)
            setData({
              ...data,
              updatedAt: result.updatedAt,
              ...(kind === 'pickup' ? { readyForPickup: true } : {}),
            })
          if (response.ok) toast.success('Email sent.')
          else toast.error(result.message || 'Could not send the email.')
        } catch {
          toast.error('Delivery could not be confirmed. Check before sending again.')
        } finally {
          // A failed delivery can still mark the order ready. Refresh both the
          // document and the recipient, who may have changed independently.
          router.refresh()
          onAttempt()
        }
      })
    }

    if (!allowed && !lastSent) return null
    return (
      <div>
        <strong>{kind === 'pickup' ? 'Pickup' : 'Feedback'}</strong>
        <div>{lastSent ? `Last sent ${new Date(lastSent).toLocaleString()}` : 'Not sent'}</div>
        {allowed && (
          <Button type="button" size="small" disabled={Boolean(problem) || sending} onClick={send}>
            {label}
          </Button>
        )}
      </div>
    )
  }

  return (
    <section aria-label="Customer emails" style={{ overflowWrap: 'anywhere' }}>
      <h4>Customer emails</h4>
      {recipient && <p>{recipient}</p>}
      {problem && sendFeedback && <p>{problem}</p>}
      {saved.readyForPickupAt && (
        <p>Marked ready {new Date(saved.readyForPickupAt).toLocaleString()}</p>
      )}
      {action(
        'pickup',
        Boolean(saved.readyForPickup),
        saved.readyForPickupEmailLastSentAt || saved.readyForPickupEmailSentAt,
      )}
      {action(
        'feedback',
        Boolean(saved.sendFeedbackEmail),
        saved.feedbackEmailLastSentAt || saved.feedbackEmailSentAt,
      )}
    </section>
  )
}
