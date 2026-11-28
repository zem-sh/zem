import { useRef, useSyncExternalStore } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { MinusIcon, PlusIcon } from '@hugeicons/core-free-icons'
import type { PaneLaunchSchema, PaneSettingsField, PaneSettingsSchema } from '@zem-sh/pane'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DialogSection, DialogSeparator } from '../shared'
import { PanePresetsSection } from './pane-presets'
import { cn } from '@/lib/utils'

function NumberStepper({ field }: { field: Extract<PaneSettingsField, { type: 'number' }> }) {
  return (
    <div className="flex items-center w-45 h-8 border border-input rounded-lg overflow-hidden bg-transparent">
      <button
        type="button"
        disabled={field.disabled}
        onClick={() => field.onChange(Math.max(field.min, field.value - 1))}
        className="flex items-center justify-center size-7 text-muted-foreground hover:bg-accent cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <HugeiconsIcon icon={MinusIcon} size={14} />
      </button>
      <Input
        type="number"
        min={field.min}
        max={field.max}
        step={1}
        value={field.value}
        disabled={field.disabled}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v)) field.onChange(Math.max(field.min, Math.min(field.max, Math.round(v))))
        }}
        className="flex-1 h-full text-center border-0 rounded-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [&:focus-visible]:ring-0"
      />
      <button
        type="button"
        disabled={field.disabled}
        onClick={() => field.onChange(Math.min(field.max, field.value + 1))}
        className="flex items-center justify-center size-7 text-muted-foreground hover:bg-accent cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <HugeiconsIcon icon={PlusIcon} size={14} />
      </button>
    </div>
  )
}

function FieldControl({ field }: { field: PaneSettingsField }) {
  switch (field.type) {
    case 'select':
      return (
        <Select value={field.value} onValueChange={field.onChange} disabled={field.disabled}>
          <SelectTrigger className="w-45">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {field.options.map(opt => (
                <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      )
    case 'toggle':
      return (
        <Switch checked={field.value} onCheckedChange={field.onChange} disabled={field.disabled} />
      )
    case 'number':
      return <NumberStepper field={field} />
    case 'text':
      return (
        <Input
          value={field.value}
          placeholder={field.placeholder}
          disabled={field.disabled}
          onChange={(e) => field.onChange(e.target.value)}
          className="w-45 h-8 text-xs bg-transparent"
        />
      )
    case 'action':
      return (
        <Button variant="outline" size="sm" onClick={field.onAction} disabled={field.disabled}>
          {field.label}
        </Button>
      )
    case 'info':
      return (
        <span className={cn('text-xs text-muted-foreground', field.mono && 'font-mono tabular-nums')}>
          {field.value}
        </span>
      )
  }
}

function SettingsItemRow({ field }: { field: PaneSettingsField }) {
  return (
    <div className="flex p-2 justify-between items-center">
      <div>
        <h2 className="text-xs font-semibold">{field.label}</h2>
        {field.description && (
          <span className="text-xs text-muted-foreground">{field.description}</span>
        )}
      </div>
      <FieldControl field={field} />
    </div>
  )
}

export function PaneSettingsView({ schema, kind, launchSchema }: { schema?: PaneSettingsSchema; kind: string; launchSchema?: PaneLaunchSchema }) {
  const noopSubscribe = useRef(() => () => { }).current
  const noopSnapshot = useRef(() => null).current
  useSyncExternalStore(schema?.subscribe ?? noopSubscribe, schema?.getSnapshot ?? noopSnapshot)

  return (
    <div className="space-y-4">
      <PanePresetsSection kind={kind} launchSchema={launchSchema} />
      <DialogSection title="SETTINGS" className="p-1">
        {!schema || schema.groups.length === 0 ? (
          <div className="flex items-center justify-center py-10 text-center">
            <p className="text-xs text-muted-foreground">No settings available for this pane.</p>
          </div>
        ) : (
          schema.groups.map(group => (
            <div key={group.title} >
              <div className="flex items-center gap-1.5 p-4">
                <span className="text-xs font-medium text-muted-foreground/80">{group.title}</span>
              </div>
              <div className="bg-background p-2 rounded-lg">
                {group.fields.map((field, index) => (
                  <div key={field.key}>
                    <SettingsItemRow field={field} />
                    {index < group.fields.length - 1 && <DialogSeparator />}
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </DialogSection>
    </div>
  )
}
