'use client'

import {
  Button,
  toast,
  useAuth,
  useConfig,
  useDocumentInfo,
  useFormModified,
  useFormProcessing,
} from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'

import { checkRole } from '@/access/utilities'
import type { Quote, User } from '@/payload-types'

export function ApproveAsGift({ quote }: { quote: Quote }) {
  const router = useRouter()
  const { user } = useAuth<User>()
  const {
    config: {
      routes: { admin, api },
    },
  } = useConfig()
  const { data, hasSavePermission } = useDocumentInfo()
  const modified = useFormModified()
  const processing = useFormProcessing()
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  if (
    !checkRole(['admin'], user) ||
    !hasSavePermission ||
    !['ready-for-review', 'in-review'].includes(quote.status)
  )
    return null

  const recipientEmail =
    quote.customerEmail?.trim() || (typeof quote.customer === 'object' && quote.customer?.email)
  if (!recipientEmail) return <p>A recipient email is required to approve a gift.</p>
  if (data?.updatedAt !== quote.updatedAt) return <p>Reload this quote before approving a gift.</p>
  if (modified || processing) return <p>Save changes before approving a gift.</p>

  function close() {
    setOpen(false)
    setError('')
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (sending) return
    setSending(true)
    setError('')
    const contact = new FormData(event.currentTarget)
    try {
      const response = await fetch(`${api}/quotes/${quote.id}/gift`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...Object.fromEntries(contact),
          recipientEmail,
          updatedAt: quote.updatedAt,
        }),
      })
      const result = await response.json()
      if (response.ok && result.orderID) {
        if (result.emailSent === false) {
          toast.error(
            `Order #${result.orderID} was created, but the confirmation email failed. Please contact the recipient.`,
            { duration: 10000 },
          )
        }
        router.replace(`${admin}/collections/orders/${result.orderID}`)
        return
      }
      setError(
        typeof result.error === 'string'
          ? result.error
          : 'Could not approve gift. Reload the quote and try again.',
      )
    } catch {
      setError('Could not confirm the result. Reload the quote to check its status.')
    }
    setSending(false)
  }

  return (
    <div>
      <Button type="button" size="small" buttonStyle="secondary" onClick={() => setOpen(true)}>
        Approve as gift
      </Button>
      {/* Keep the pickup form outside Payload's document form. */}
      {open &&
        createPortal(
          <dialog
            aria-label="Approve as gift"
            ref={(dialog) => {
              if (dialog && !dialog.open) dialog.showModal()
            }}
            onCancel={(event) => {
              if (sending) event.preventDefault()
            }}
            onClose={close}
            style={{
              width: 'min(30rem, 95vw)',
              margin: 'auto',
              background: 'var(--theme-bg)',
              color: 'var(--theme-text)',
              padding: '1.5rem',
              border: '1px solid var(--theme-elevation-250)',
            }}
          >
            <form onSubmit={confirm}>
              <h3>Approve quote #{quote.id} as a gift?</h3>
              <ul>
                {quote.items.map((item, i) => (
                  <li key={item.id ?? i}>
                    {item.quantity} ×{' '}
                    {(typeof item.model === 'object' && item.model?.originalFilename) ||
                      `Model ${i + 1}`}
                  </li>
                ))}
              </ul>
              <p>
                Queue only these copies and email <strong>{recipientEmail}</strong> a confirmation
                that nothing is owed. No checkout is needed.
              </p>
              <fieldset disabled={sending}>
                <legend>Pickup contact</legend>
                {Object.entries({
                  firstName: 'First name',
                  lastName: 'Last name',
                  phone: 'Phone',
                }).map(([name, label]) => (
                  <label
                    key={name}
                    className="field-type text"
                    style={{ display: 'block', marginTop: '0.75rem' }}
                  >
                    {label}
                    <input
                      name={name}
                      type={name === 'phone' ? 'tel' : 'text'}
                      required
                      pattern=".*\S.*"
                      autoComplete="off"
                    />
                  </label>
                ))}
              </fieldset>
              {error && <p role="alert">{error}</p>}
              <Button type="submit" disabled={sending}>
                {sending ? 'Approving…' : 'Create $0 order and email'}
              </Button>
              <Button type="button" buttonStyle="transparent" disabled={sending} onClick={close}>
                Cancel
              </Button>
            </form>
          </dialog>,
          document.body,
        )}
    </div>
  )
}
