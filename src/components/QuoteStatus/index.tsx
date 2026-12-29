import { QuoteStatus as StatusOptions } from '@/payload-types'
import { cn } from '@/utilities/cn'
import { type EstimateItem, getCustomerQuoteStatusLabel } from '@/utilities/quotes/presentation'

type Props = {
  items: EstimateItem[]
  status: StatusOptions
  className?: string
}

export const QuoteStatus: React.FC<Props> = ({ status, className, items }) => {
  return (
    <div
      className={cn(
        'text-xs tracking-widest font-mono uppercase py-0 px-2 rounded w-fit',
        className,
        {
          'bg-primary/10': status === 'new',
          'bg-primary/20': status === 'queued',
          'bg-primary/30': status === 'sliced',
          'bg-warning/30': status === 'ready-for-review',
          'bg-warning': status === 'in-review',
          'bg-success': status === 'approved' || status === 'gifted',
          'bg-error/30': status === 'rejected',
        },
      )}
    >
      {getCustomerQuoteStatusLabel(status, items)}
    </div>
  )
}
