import { useRef, useSyncExternalStore } from 'react'
import { MinusIcon, PlusIcon } from '@hugeicons/core-free-icons'
import type { PaneLaunchSchema, PaneSettingsField, PaneSettingsSchema } from '@zem-sh/pane'
import { DialogRow, DialogSection, DialogSeparator } from '../shared'
import { paneSettingsFieldId, paneSettingsSectionId } from './search'
import { PanePresetsSection } from './pane-presets'
import { cn } from '@/lib/utils'
import { Button, ButtonGroup, Icon, Input, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, Switch } from '@zem-sh/ui'

function NumberStepper({ field }: { field: Extract<PaneSettingsField, { type: 'number' }> }) {
  return (
    <ButtonGroup className="w-45">
      <Button
        variant="outline"
        size="lg"
        aria-label="Decrease"
        disabled={field.disabled}
        onClick={() => field.onChange(Math.max(field.min, field.value - 1))}
      >
        <Icon icon={MinusIcon} />
      </Button>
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
        className="text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <Button
        variant="outline"
        size="lg"
        aria-label="Increase"
        disabled={field.disabled}
        onClick={() => field.onChange(Math.min(field.max, field.value + 1))}
      >
        <Icon icon={PlusIcon} />
      </Button>
    </ButtonGroup>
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
          className="w-45"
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

function SettingsItemRow({ field, itemId }: { field: PaneSettingsField; itemId: string }) {
  return (
    <DialogRow label={field.label} itemId={itemId} description={'description' in field ? field.description : undefined}>
      <FieldControl field={field} />
    </DialogRow>
  )
}

export function PaneSettingsView({ schema, kind, launchSchema }: { schema?: PaneSettingsSchema; kind: string; launchSchema?: PaneLaunchSchema }) {
  const noopSubscribe = useRef(() => () => { }).current
  const noopSnapshot = useRef(() => null).current
  useSyncExternalStore(schema?.subscribe ?? noopSubscribe, schema?.getSnapshot ?? noopSnapshot)

  return (
    <>
      <PanePresetsSection kind={kind} launchSchema={launchSchema} />
      <DialogSection title="SETTINGS" itemId={paneSettingsSectionId(kind)}>
        {!schema || schema.groups.length === 0 ? (
          <div className="flex items-center justify-center py-10 text-center">
            <p className="text-xs text-muted-foreground">No settings available for this pane.</p>
          </div>
        ) : (
          schema.groups.map((group, groupIndex) => (
            <div key={group.title} >
              <div className="flex items-center gap-1.5 p-4">
                <span className="text-sm font-medium text-muted-foreground/80">{group.title}</span>
              </div>
              <div className="bg-background p-2 rounded-lg">
                {group.fields.map((field, index) => (
                  <div key={field.key}>
                    <SettingsItemRow field={field} itemId={paneSettingsFieldId(kind, groupIndex, field.key)} />
                    {index < group.fields.length - 1 && <DialogSeparator />}
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </DialogSection>
    </>
  )
}
