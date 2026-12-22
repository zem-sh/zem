import { useEffect, useMemo, useRef, useState } from 'react'
import { TrashIcon } from '@hugeicons/core-free-icons'
import { paneRegistry, type PaneLaunchField } from '@zem-sh/pane'
import { useLaunchPresetStore, type LaunchPreset } from '@/store/launch-preset-store'
import { DialogRow, DialogSeparator } from './shared'
import { Button, Dialog, DialogContent, DialogFooter, DialogTitle, Icon, Input, NumberInput, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, Switch } from '@zem-sh/ui'

function FieldControl({ field, value, onChange }: { field: PaneLaunchField; value: unknown; onChange: (v: unknown) => void }) {
  switch (field.type) {
    case 'select':
      return (
        <Select value={String(value ?? '')} onValueChange={(v) => onChange(v)} disabled={field.disabled}>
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
        <Switch checked={Boolean(value)} onCheckedChange={(v) => onChange(v)} disabled={field.disabled} />
      )
    case 'number':
      return (
        <NumberInput
          value={Number(value ?? field.value)}
          min={field.min}
          max={field.max}
          disabled={field.disabled}
          onChange={onChange}
        />
      )
    case 'text':
      return (
        <Input
          value={String(value ?? '')}
          placeholder={field.placeholder}
          disabled={field.disabled}
          onChange={(e) => onChange(e.target.value)}
          className="w-45"
        />
      )
    case 'action':
      return null
    case 'info':
      return <span className="text-xs text-muted-foreground">{field.value}</span>
  }
}

interface PaneLaunchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: string
}

export function PaneLaunchDialog({ open, onOpenChange, kind }: PaneLaunchDialogProps) {
  const descriptor = paneRegistry.get(kind)
  const schema = descriptor?.launchSchema
  const fields = schema?.fields ?? []
  const presets = useLaunchPresetStore(s => s.presets)
  const addPreset = useLaunchPresetStore(s => s.addPreset)
  const removePreset = useLaunchPresetStore(s => s.removePreset)

  const [values, setValues] = useState<Record<string, unknown>>({})
  const [presetName, setPresetName] = useState('')

  const kindPresets = useMemo(() => presets.filter(p => p.kind === kind), [presets, kind])
  const hasLoadedOptions = useRef(new Set<string>())

  useEffect(() => {
    if (!open) return
    const init: Record<string, unknown> = {}
    for (const field of fields) {
      if ('value' in field) init[field.key] = field.value
    }
    setValues(init)
    setPresetName('')
  }, [open, kind, fields])

  useEffect(() => {
    for (const field of fields) {
      if (field.type !== 'select' || !field.optionsLoader) continue
      if (hasLoadedOptions.current.has(field.key)) continue
      hasLoadedOptions.current.add(field.key)
      field.optionsLoader().then(options => {
        setValues(prev => ({ ...prev, [`__options_${field.key}`]: options }))
      }).catch(() => {})
    }
  }, [fields])

  const selectOptions = (field: Extract<PaneLaunchField, { type: 'select' }>) =>
    (values[`__options_${field.key}`] as { value: string; label: string }[] | undefined) ?? field.options

  const effectiveField = (field: PaneLaunchField): PaneLaunchField =>
    field.type === 'select' ? { ...field, options: selectOptions(field) } : field

  const setField = (key: string, v: unknown) => {
    setValues(prev => ({ ...prev, [key]: v }))
  }

  const collectParams = () => {
    const params: Record<string, unknown> = {}
    for (const field of fields) {
      params[field.key] = values[field.key] ?? ('value' in field ? field.value : undefined)
    }
    return params
  }

  const handleOpen = () => {
    if (!descriptor || !fields.length) return
    const params = collectParams()
    window.dispatchEvent(new CustomEvent('pane:new-tile', {
      detail: { kind: descriptor.id, params: { launch: params } },
    }))
    onOpenChange(false)
  }

  const handleSavePreset = () => {
    const name = presetName.trim()
    if (!name) return
    addPreset({
      id: crypto.randomUUID(),
      kind,
      name,
      params: collectParams(),
      updatedAt: Date.now(),
    })
    setPresetName('')
  }

  const loadPreset = (preset: LaunchPreset) => {
    setValues(prev => ({ ...prev, ...preset.params }))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogTitle>{descriptor?.title ?? kind} — Open with parameters</DialogTitle>

        {!descriptor || !schema || fields.length === 0 ? (
          <p className="text-xs text-muted-foreground">This pane has no launch parameters.</p>
        ) : (
          <div className="space-y-2">
            {fields.map((field, index) => (
              <div key={field.key}>
                <DialogRow
                  label={field.label}
                  description={'description' in field ? field.description : undefined}
                >
                  <FieldControl
                    field={effectiveField(field)}
                    value={values[field.key]}
                    onChange={(v) => setField(field.key, v)}
                  />
                </DialogRow>
                {index < fields.length - 1 && <DialogSeparator />}
              </div>
            ))}

            <DialogSeparator />

            {kindPresets.length > 0 && (
              <div>
                <h2 className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Presets</h2>
                <div className="divide-y divide-border/60 overflow-hidden rounded-lg bg-muted">
                  {kindPresets.map(preset => (
                    <div key={preset.id} className="flex items-center gap-2 px-2 py-1">
                      <button
                        type="button"
                        onClick={() => loadPreset(preset)}
                        className="flex-1 rounded px-1 py-1 text-left text-xs transition-colors hover:bg-background/30"
                      >
                        {preset.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => removePreset(preset.id)}
                        className="p-1 text-muted-foreground hover:text-red-700 dark:hover:text-red-400"
                      >
                        <Icon icon={TrashIcon} size="sm" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 px-2 pt-1">
              <Input
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Save current values as preset…"
                className="flex-1"
                onKeyDown={(e) => { if (e.key === 'Enter') handleSavePreset() }}
              />
              <Button variant="outline" onClick={handleSavePreset} disabled={!presetName.trim()}>
                Save
              </Button>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button className="w-32" onClick={handleOpen} disabled={!descriptor || fields.length === 0}>
            Open pane
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
