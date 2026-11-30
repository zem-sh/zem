import { useEffect, useMemo, useRef, useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, CheckIcon, MinusIcon, PencilIcon, PlusIcon, TrashIcon } from '@hugeicons/core-free-icons'
import type { PaneLaunchField, PaneLaunchSchema } from '@zem-sh/pane'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DialogSection, DialogSeparator } from '../shared'
import { useLaunchPresetStore, type LaunchPreset } from '@/store/launch-preset-store'

function NumberStepper({ field, value, onChange }: { field: Extract<PaneLaunchField, { type: 'number' }>; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center w-45 h-8 border border-input rounded-lg overflow-hidden bg-transparent">
      <button
        type="button"
        disabled={field.disabled}
        onClick={() => onChange(Math.max(field.min, value - 1))}
        className="flex items-center justify-center size-7 text-muted-foreground hover:bg-accent cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <HugeiconsIcon icon={MinusIcon} size={14} />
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
        <HugeiconsIcon icon={PlusIcon} size={14} />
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

function FieldRow({ field, value, onChange }: { field: PaneLaunchField; value: unknown; onChange: (v: unknown) => void }) {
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

function formatParams(params: Record<string, unknown>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${String(v)}`)
  return parts.join(' · ')
}

interface ParamRow {
  key: string
  value: string
}

function CustomParamEditor({ rows, onChange }: { rows: ParamRow[]; onChange: (rows: ParamRow[]) => void }) {
  const setRow = (index: number, patch: Partial<ParamRow>) => {
    onChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  }
  const removeRow = (index: number) => {
    onChange(rows.filter((_, i) => i !== index))
  }
  const addRow = () => {
    onChange([...rows, { key: '', value: '' }])
  }
  return (
    <div className="space-y-1">
      {rows.map((row, index) => (
        <div key={index} className="flex items-center gap-2">
          <Input
            value={row.key}
            onChange={(e) => setRow(index, { key: e.target.value })}
            placeholder="key"
            className="h-8 text-xs flex-1"
          />
          <Input
            value={row.value}
            onChange={(e) => setRow(index, { value: e.target.value })}
            placeholder="value"
            className="h-8 text-xs flex-1"
          />
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-red-700 dark:hover:text-red-400 shrink-0" onClick={() => removeRow(index)}>
            <HugeiconsIcon icon={Cancel01Icon} size={13} />
          </Button>
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={addRow} className="w-full">
        <HugeiconsIcon icon={PlusIcon} size={13} className="mr-1" />
        Add parameter
      </Button>
    </div>
  )
}

interface PanePresetsSectionProps {
  kind: string
  launchSchema?: PaneLaunchSchema
}

export function PanePresetsSection({ kind, launchSchema }: PanePresetsSectionProps) {
  const presets = useLaunchPresetStore(s => s.presets)
  const addPreset = useLaunchPresetStore(s => s.addPreset)
  const removePreset = useLaunchPresetStore(s => s.removePreset)

  const fields = launchSchema?.fields ?? []
  const kindPresets = useMemo(() => presets.filter(p => p.kind === kind), [presets, kind])

  const [name, setName] = useState('')
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [customParams, setCustomParams] = useState<ParamRow[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const loadedOptions = useRef(new Set<string>())

  useEffect(() => {
    if (!showCreate) return
    const init: Record<string, unknown> = {}
    for (const field of fields) {
      init[field.key] = field.value
    }
    setValues(init)
    setCustomParams([])
    setName('')
    setEditingId(null)
  }, [showCreate, fields])

  useEffect(() => {
    for (const field of fields) {
      if (field.type !== 'select' || !field.optionsLoader) continue
      if (loadedOptions.current.has(field.key)) continue
      loadedOptions.current.add(field.key)
      field.optionsLoader().then(options => {
        setValues(prev => ({ ...prev, [`__options_${field.key}`]: options }))
      }).catch(() => { })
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
    for (const row of customParams) {
      const key = row.key.trim()
      if (key) params[key] = row.value
    }
    return params
  }

  const handleSave = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    addPreset({
      id: editingId ?? crypto.randomUUID(),
      kind,
      name: trimmed,
      params: collectParams(),
      updatedAt: Date.now(),
    })
    setShowCreate(false)
    setEditingId(null)
  }

  const handleEdit = (preset: LaunchPreset) => {
    setEditingId(preset.id)
    setName(preset.name)
    const init: Record<string, unknown> = { ...preset.params }
    for (const field of fields) {
      if (init[field.key] === undefined) init[field.key] = field.value
    }
    setValues(init)
    const schemaKeys = new Set(fields.map(f => f.key))
    const customRows: ParamRow[] = Object.entries(preset.params)
      .filter(([key]) => !schemaKeys.has(key))
      .map(([key, value]) => ({ key, value: String(value ?? '') }))
    setCustomParams(customRows)
    setShowCreate(true)
  }

  return (
    <DialogSection
      title="PRESETS"
      description="Saved launch parameters for this pane"
      className="p-1"
      actions={
        <Button variant="ghost" onClick={() => setShowCreate(v => !v)}>
          {showCreate ? <HugeiconsIcon icon={Cancel01Icon} size={13} /> : <HugeiconsIcon icon={PlusIcon} size={13} />}
          Create preset
        </Button>
      }
    >
      {kindPresets.length === 0 && !showCreate ? (
        <div className="flex flex-col items-center justify-center py-6 text-center gap-2">
          <p className="text-xs text-muted-foreground">No presets yet.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {kindPresets.map((preset, index) => (
            <div key={preset.id}>
              <div className="flex p-2 justify-between items-center gap-3 group">
                <div className="min-w-0">
                  <h2 className="text-xs font-semibold">{preset.name}</h2>
                  <span className="text-xs text-muted-foreground truncate block">
                    {formatParams(preset.params)}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button variant="ghost" size="icon-sm" onClick={() => handleEdit(preset)}>
                    <HugeiconsIcon icon={PencilIcon} size={13} />
                  </Button>
                  <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-red-700 dark:hover:text-red-400" onClick={() => removePreset(preset.id)}>
                    <HugeiconsIcon icon={TrashIcon} size={13} />
                  </Button>
                </div>
              </div>
              {index < kindPresets.length - 1 && <DialogSeparator />}
            </div>
          ))}

          {showCreate && (
            <>
              <DialogSeparator />
              <div className="p-2 space-y-2">
                <h2 className="text-xs font-semibold">{editingId ? 'Edit preset' : 'New preset'}</h2>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Preset name (e.g. Nvim clean)"
                  className="h-8 text-xs"
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSave() }}
                />
                {fields.map((field, index) => (
                  <div key={field.key}>
                    <FieldRow field={effectiveField(field)} value={values[field.key]} onChange={(v) => setField(field.key, v)} />
                    {index < fields.length - 1 && <DialogSeparator />}
                  </div>
                ))}
                {fields.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    This pane has no built-in launch parameters — add custom ones below.
                  </p>
                )}
                <CustomParamEditor rows={customParams} onChange={setCustomParams} />
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="outline" size="sm" onClick={() => setShowCreate(false)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleSave} disabled={!name.trim()}>
                    <HugeiconsIcon icon={CheckIcon} size={13} className="mr-1" />
                    {editingId ? 'Save changes' : 'Save preset'}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </DialogSection>
  )
}
