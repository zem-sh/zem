import { useMemo, useState, type ReactNode } from 'react'
import { ChevronRightIcon } from '@hugeicons/core-free-icons'
import type { AddonConfigField } from '@/lib/api'
import { Accordion } from '@/components/accordion'
import { cn } from '@/lib/utils'
import { Icon, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from '@zem-sh/ui'

interface ConfigItem {
  kind: 'field' | 'group'
  field?: AddonConfigField
  title?: string
  fields?: AddonConfigField[]
}

function splitLabel(label: string): { label: string; unit: string | null } {
  const unitMatch = label.match(/\(([^)]+)\)/)
  return {
    label: unitMatch ? label.replace(/\s*\([^)]+\)/, '') : label,
    unit: unitMatch ? unitMatch[1] : null,
  }
}

function FieldRow({
  field,
  value,
  onChange,
  disabled,
}: {
  field: AddonConfigField
  value: any
  onChange: (value: any) => void
  disabled?: boolean
}) {
  const displayValue = value ?? field.default
  const { label, unit } = splitLabel(field.label)
  const hasChoices = (field.choices?.length ?? 0) > 0

  let control: ReactNode
  if (hasChoices) {
    control = (
      <Select value={String(displayValue)} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger className="h-8 w-44 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {field.choices.map(choice => (
            <SelectItem key={choice.value} value={choice.value} className="text-xs">
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  } else if (field.type === 'boolean') {
    control = (
      <Switch
        checked={displayValue === 'true' || displayValue === true}
        onCheckedChange={(checked) => onChange(checked ? 'true' : 'false')}
        disabled={disabled}
      />
    )
  } else if (field.type === 'number') {
    control = (
      <Input
        type="number"
        value={displayValue}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-32 text-xs"
        disabled={disabled}
        endAddon={
          unit ? (
            <span className="pr-1 text-[10px] leading-none text-muted-foreground">{unit}</span>
          ) : undefined
        }
      />
    )
  } else {
    control = (
      <Input
        type="text"
        value={displayValue}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-56 text-xs"
        disabled={disabled}
      />
    )
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg px-1.5 py-1.5">
      <div className="min-w-0 flex-1">
        <div className="text-sm leading-5">{label}</div>
        {field.description && (
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{field.description}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center">{control}</div>
    </div>
  )
}

/**
 * Manifest config fields rendered as accordion sections, with optional
 * labelled cards inside a section (e.g. one card per detected coding agent).
 * Values are flat name → value entries.
 */
export function AddonConfigSections({
  fields,
  values,
  onChange,
  disabled,
}: {
  fields: AddonConfigField[]
  values: Record<string, any>
  onChange: (name: string, value: any) => void
  disabled?: boolean
}) {
  const sections = useMemo(() => {
    const order: string[] = []
    const map = new Map<string, AddonConfigField[]>()
    for (const field of fields) {
      const title = field.section?.trim() || 'General'
      if (!map.has(title)) {
        map.set(title, [])
        order.push(title)
      }
      map.get(title)!.push(field)
    }
    return order.map(title => ({ title, fields: map.get(title)! }))
  }, [fields])

  const [closed, setClosed] = useState<Record<string, boolean>>({})

  if (sections.length === 0) return null

  return (
    <div className="space-y-1.5">
      {sections.map(section => {
        const open = !closed[section.title]
        const items: ConfigItem[] = []
        const seenGroups = new Set<string>()
        for (const field of section.fields) {
          const group = field.group?.trim()
          if (!group) {
            items.push({ kind: 'field', field })
          } else if (!seenGroups.has(group)) {
            seenGroups.add(group)
            items.push({
              kind: 'group',
              title: group,
              fields: section.fields.filter(f => f.group?.trim() === group),
            })
          }
        }
        const count = section.fields.length
        return (
          <Accordion
            key={section.title}
            open={open}
            onOpenChange={(next) => setClosed(prev => ({ ...prev, [section.title]: !next }))}
            className="rounded-xl bg-card"
            triggerClassName="px-2.5 py-2"
            title={
              <div className="flex w-full items-center gap-1.5">
                <Icon
                  icon={ChevronRightIcon}
                  size="sm"
                  className={cn(
                    'shrink-0 text-muted-foreground transition-transform duration-200',
                    open && 'rotate-90',
                  )}
                />
                <span className="truncate text-sm font-medium leading-5 text-muted-foreground">{section.title}</span>
                <span className="ml-auto shrink-0 rounded-md bg-muted/60 px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-muted-foreground">
                  {count}
                </span>
              </div>
            }
          >
            <div className="space-y-0.5 p-1">
              {items.map((item, index) => {
                if (item.kind === 'group' && item.fields) {
                  return (
                    <div key={`group:${item.title}`} className={cn('rounded-lg bg-muted/40 p-1', index > 0 && 'mt-1')}>
                      <div className="px-1.5 pb-0.5 pt-1 text-xs font-medium text-foreground">{item.title}</div>
                      <div>
                        {item.fields.map(field => (
                          <FieldRow
                            key={field.name}
                            field={field}
                            value={values[field.name]}
                            disabled={disabled}
                            onChange={(value) => onChange(field.name, value)}
                          />
                        ))}
                      </div>
                    </div>
                  )
                }
                const field = item.field!
                return (
                  <FieldRow
                    key={field.name}
                    field={field}
                    value={values[field.name]}
                    disabled={disabled}
                    onChange={(value) => onChange(field.name, value)}
                  />
                )
              })}
            </div>
          </Accordion>
        )
      })}
    </div>
  )
}
