import { ActionEmail } from './components/action-email'
import { MultilineText } from './components/multiline-text'

export const ORDER_FEEDBACK_SUBJECT = 'How was your order?'

type Props = {
  buttonLabel: string
  feedbackURL: string
  message: string
}

export default function OrderFeedbackEmail({ buttonLabel, feedbackURL, message }: Props) {
  return (
    <ActionEmail
      body={[<MultilineText key="message" text={message} />]}
      cta={{ label: buttonLabel, url: feedbackURL }}
      eyebrow="Order feedback"
      footer="You received this email because this address is attached to an order."
      headline={ORDER_FEEDBACK_SUBJECT}
      preview={ORDER_FEEDBACK_SUBJECT}
    />
  )
}

OrderFeedbackEmail.PreviewProps = {
  buttonLabel: 'Leave feedback',
  feedbackURL: 'https://example.com/feedback',
  message: 'Thanks for your order!\n\nWe’d love to hear how it went.',
}
