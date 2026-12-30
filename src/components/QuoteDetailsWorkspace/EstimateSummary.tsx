import { AlertTriangleIcon, ClockIcon, LoaderCircleIcon, WeightIcon } from 'lucide-react'

import { Label } from '@/components/ui/label'
import { cn } from '@/utilities/cn'
import { formatDuration, formatWeight } from '@/utilities/formatPrintMetrics'

import type { QuoteWorkspaceItem } from './types'

const progress: Record<string, string> = {
  queued: 'Waiting for the slicer',
  'collecting-context': 'Preparing printer settings',
  slicing: 'Slicing your model',
  parsing: 'Calculating material, time and price',
}

export const EstimateSummary = ({
  canSubmit = false,
  item,
  slicingDirty,
}: {
  canSubmit?: boolean
  item: QuoteWorkspaceItem
  slicingDirty: boolean
}) => (
  <div className={cn('min-h-20', slicingDirty && 'text-primary/45')}>
    <Label>Estimate</Label>
    {progress[item.gcodeStatus ?? ''] && (
      <div role="status" className="mt-2 text-xs">
        <span className="inline-flex items-center gap-2 font-medium">
          <LoaderCircleIcon aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          {progress[item.gcodeStatus ?? '']}
        </span>
        <p className="mt-1 text-primary/70">
          This updates automatically. Complex models can take a few minutes.
        </p>
      </div>
    )}
    <p
      aria-hidden={!slicingDirty}
      className={cn('mt-1 min-h-4 text-xs', !slicingDirty && 'invisible')}
    >
      Based on saved setup
    </p>
    <div className="mt-2 grid gap-2 text-sm">
      <span className="inline-flex h-5 min-w-0 items-center gap-2 whitespace-nowrap">
        <ClockIcon className="size-4 shrink-0" />
        {item.gcodeDuration !== null
          ? formatDuration(item.gcodeDuration)
          : item.gcodeStatus === 'failed'
            ? 'Unavailable'
            : 'Pending'}
      </span>
      <span className="inline-flex h-5 min-w-0 items-center gap-2 whitespace-nowrap">
        <WeightIcon className="size-4 shrink-0" />
        {item.gcodeWeight !== null
          ? formatWeight(item.gcodeWeight)
          : item.gcodeStatus === 'failed'
            ? 'Unavailable'
            : 'Pending'}
      </span>
    </div>
    {item.gcodeStatus === 'failed' && item.gcodePrice === null ? (
      <p className="mt-2 inline-flex items-center gap-2 text-sm text-amber-700">
        <AlertTriangleIcon className="size-4" />
        We couldn&apos;t create an automatic estimate for this model.
        {canSubmit ? ' Send it for review so we can price it manually.' : null}
      </p>
    ) : null}
  </div>
)
