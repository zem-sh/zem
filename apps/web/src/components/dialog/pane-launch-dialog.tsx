import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { paneRegistry, type PaneLaunchField } from '@zem/pane'
import { useLayoutStore } from '@/store/layout-store'
import { createPane } from '@/lib/queries'
import { useLaunchPresetStore, type LaunchPreset } from '@/store/launch-preset-store'
import { SettingsSeparator } from './settings/shared'

function NumberStepper({ field, value, onChange }: { field: Extract<PaneLaunchField, { type: 'number' }>; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center w-45 h-8 border border-input rounded-lg overflow-hidden bg-transparent">
      <button
        type="button"
        disabled={field.disabled}
        onClick={() => onChange(Math.max(field.min, value - 1))}
        className="flex items-center justify-center size-7 text-muted-foreground hover:bg-accent cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Minus size={14} />
      </button>
      <Input
        type="number"
        min={field.min}
        max={field.max}
        step={1}
        value={value}
        disabled={field.disabled}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v)) onChange(Math.max(field.min, Math.min(field.max, Math.round(v))))
        }}
        className="flex-1 h-full text-center border-0 rounded-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [&:focus-visible]:ring-0"
      />
      <button
        type="button"
        disabled={field.disabled}
        onClick={() => onChange(Math.min(field.max, value + 1))}
        className="flex items-center justify-center size-7 text-muted-foreground hover:bg-accent cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Plus size={14} />
      </button>
    </div>
  )
}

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
      return <NumberStepper field={field} value={Number(value ?? field.value)} onChange={onChange} />
    case 'text':
      return (
        <Input
          value={String(value ?? '')}
          placeholder={field.placeholder}
          disabled={field.disabled}
          onChange={(e) => onChange(e.target.value)}
          className="w-45 h-8 text-xs bg-transparent"
        />
      )
    case 'action':
      return null
  }
}

function SettingsItemRow({ field, value, onChange }: { field: PaneLaunchField; value: unknown; onChange: (v: unknown) => void }) {
  return (
    <div className="flex p-2 justify-between items-center">
      <div>
        <h2 className="text-xs font-semibold">{field.label}</h2>
        {field.description && (
          <span className="text-xs text-muted-foreground">{field.description}</span>
        )}
      </div>
      <FieldControl field={field} value={value} onChange={onChange} />
    </div>
  )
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
  const [opening, setOpening] = useState(false)

  const kindPresets = useMemo(() => presets.filter(p => p.kind === kind), [presets, kind])
  const hasLoadedOptions = useRef(new Set<string>())

  useEffect(() => {
    if (!open) return
    const init: Record<string, unknown> = {}
    for (const field of fields) {
      init[field.key] = field.value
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
      params[field.key] = values[field.key] ?? field.value
    }
    return params
  }

  const handleOpen = async () => {
    if (!descriptor || !fields.length) return
    setOpening(true)
    try {
      const activeTab = useLayoutStore.getState().projects[useLayoutStore.getState().focusedWs]
      const project = activeTab
      const tab = project?.tabs.find(t => t.id === (project.focusedTabId ?? project.tabs[0]?.id)) ?? project?.tabs[0]
      if (!project || !tab) return
      const colCount = project.tabs.find(t => t.id === tab.id)?.columns.length ?? 0
      const params = collectParams()
      const created = await createPane({
        tab_id: tab.id,
        kind: descriptor.kind,
        name: '',
        width: 0.5,
        height: 1,
        position: colCount,
        column_idx: colCount,
        row_idx: 0,
        extra: JSON.stringify({ launch: params }),
      })
      useLayoutStore.getState().focusNewPane(project.id, String(colCount), 0, created.id)
      onOpenChange(false)
    } catch {
    } finally {
      setOpening(false)
    }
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
      <DialogContent showCloseButton className="sm:max-w-md">
        <DialogTitle>{descriptor?.title ?? kind} — Open with parameters</DialogTitle>

        {!descriptor || !schema || fields.length === 0 ? (
          <p className="text-xs text-muted-foreground">This pane has no launch parameters.</p>
        ) : (
          <div className="space-y-2">
            {fields.map((field, index) => (
              <div key={field.key}>
                <SettingsItemRow
                  field={effectiveField(field)}
                  value={values[field.key]}
                  onChange={(v) => setField(field.key, v)}
                />
                {index < fields.length - 1 && <SettingsSeparator />}
              </div>
            ))}

            <SettingsSeparator />

            {kindPresets.length > 0 && (
              <div>
                <h2 className="text-xs font-semibold p-2">Presets</h2>
                <div className="space-y-1 px-2">
                  {kindPresets.map(preset => (
                    <div key={preset.id} className="flex items-center gap-2 py-1">
                      <button
                        type="button"
                        onClick={() => loadPreset(preset)}
                        className="flex-1 text-left text-xs px-2 py-1.5 rounded hover:bg-accent transition-colors"
                      >
                        {preset.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => removePreset(preset.id)}
                        className="p-1 text-muted-foreground hover:text-red-400"
                      >
                        <Trash2 size={12} />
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
                className="h-8 text-xs flex-1"
                onKeyDown={(e) => { if (e.key === 'Enter') handleSavePreset() }}
              />
              <Button variant="outline" size="sm" onClick={handleSavePreset} disabled={!presetName.trim()}>
                Save
              </Button>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)} disabled={opening}>
            Cancel
          </Button>
          <Button className="flex-1" onClick={handleOpen} disabled={opening || !descriptor || fields.length === 0}>
            {opening ? 'Opening...' : 'Open pane'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
