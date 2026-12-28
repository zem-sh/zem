import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DialogSection, DialogRow } from '../shared'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@zem-sh/ui'
import { adminApi, layoutApi } from '@/lib/api'

/** Radix Select forbids an empty item value; this stands for "inherit". */
const INHERIT_VALUE = '__server_default__'

interface LayoutTabProps {
  /** Selected override, or `null` to inherit the server default. */
  value: string | null
  onChange: (value: string | null) => void
  /** Shared General tab actions (Save) shown in this first section header. */
  actions?: ReactNode
}

/**
 * Per-session default layout override for new tabs. The options come from the
 * server's engine list (built-ins plus any add-on layouts) so a future layout
 * extension shows up here without changes.
 */
export function LayoutTab({ value, onChange, actions }: LayoutTabProps) {
  const { data: engines = [] } = useQuery({
    queryKey: ['layout-engines'],
    queryFn: () => layoutApi.engines(),
    staleTime: 60_000,
  })

  // The server-wide default is an admin endpoint; non-admin users still get
  // the inherit option, just without naming the server default engine.
  const { data: serverDefault } = useQuery({
    queryKey: ['admin-default-layout'],
    queryFn: () => adminApi.getDefaultLayout(),
    staleTime: 30_000,
    retry: false,
  })

  const engineLabel = (id: string) => engines.find(e => e.id === id)?.name ?? id
  const serverDefaultId = serverDefault?.layout_type ?? 'tiling'
  const serverDefaultLabel = serverDefault
    ? `Use server default (${engineLabel(serverDefaultId)})`
    : 'Use server default'

  // Keep a stored override visible even when its add-on is not loaded.
  const missingOverride =
    value !== null && engines.length > 0 && !engines.some(e => e.id === value) ? value : null
  const options = [
    ...engines.map(e => ({ id: e.id, name: e.name, unavailable: false })),
    ...(missingOverride ? [{ id: missingOverride, name: engineLabel(missingOverride), unavailable: true }] : []),
  ]

  return (
    <DialogSection
      title="DEFAULT LAYOUT"
      itemId="session-general-default-layout"
      description="Layout engine new tabs in this session start on. Tabs already created keep their own layout."
      actions={actions}
    >
      <DialogRow
        label="Layout"
        itemId="session-general-default-layout-select"
        description="Overrides the server default for this session"
      >
        <Select
          value={value ?? INHERIT_VALUE}
          onValueChange={next => {
            const id = String(next)
            onChange(id === INHERIT_VALUE ? null : id)
          }}
        >
          <SelectTrigger className="w-45">
            <SelectValue>
              {value === null
                ? serverDefaultLabel
                : `${engineLabel(value)}${missingOverride ? ' (unavailable)' : ''}`}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value={INHERIT_VALUE}>{serverDefaultLabel}</SelectItem>
              {options.map(option => (
                <SelectItem key={option.id} value={option.id} disabled={option.unavailable}>
                  {option.unavailable ? `${option.name} (unavailable)` : option.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </DialogRow>
    </DialogSection>
  )
}
