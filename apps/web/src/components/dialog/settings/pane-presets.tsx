import { useEffect, useMemo, useRef, useState } from 'react'
import { Cancel01Icon, CheckIcon, Edit03Icon, PlusIcon, TrashIcon } from '@hugeicons/core-free-icons'
import type { PaneLaunchField, PaneLaunchSchema } from '@zem-sh/pane'
import { DialogRow, DialogSection, DialogSeparator } from '../shared'
import { panePresetsSectionId } from './search'
import { useLaunchPresetStore, type LaunchPreset } from '@/store/launch-preset-store'
import { Button, Icon, Input, NumberInput, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, Switch } from '@zem-sh/ui'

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
  }
}

function FieldRow({ field, value, onChange }: { field: PaneLaunchField; value: unknown; onChange: (v: unknown) => void }) {
  return (
    <DialogRow label={field.label} description={'description' in field ? field.description : undefined}>
      <FieldControl field={field} value={value} onChange={onChange} />
    </DialogRow>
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
            className="flex-1"
          />
          <Input
            value={row.value}
            onChange={(e) => setRow(index, { value: e.target.value })}
            placeholder="value"
            className="flex-1"
          />
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-red-700 dark:hover:text-red-400 shrink-0" onClick={() => removeRow(index)}>
            <Icon icon={Cancel01Icon} size="md" />
          </Button>
        </div>
      ))}
      <Button variant="outline" onClick={addRow} className="w-full">
        <Icon icon={PlusIcon} className="mr-1" size="md" />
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
      if ('value' in field) init[field.key] = field.value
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
      params[field.key] = values[field.key] ?? ('value' in field ? field.value : undefined)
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
      if (init[field.key] === undefined && 'value' in field) init[field.key] = field.value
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
      itemId={panePresetsSectionId(kind)}
      firstSection
      description="Saved launch parameters for this pane"
      actions={
        <Button variant="ghost" onClick={() => setShowCreate(v => !v)}>
          {showCreate ? <Icon icon={Cancel01Icon} size="md" /> : <Icon icon={PlusIcon} size="md" />}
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
                  <h2 className="text-sm font-semibold">{preset.name}</h2>
                  <span className="text-xs text-muted-foreground truncate block">
                    {formatParams(preset.params)}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button variant="ghost" size="icon-sm" onClick={() => handleEdit(preset)}>
                    <Icon icon={Edit03Icon} size="md" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-red-700 dark:hover:text-red-400" onClick={() => removePreset(preset.id)}>
                    <Icon icon={TrashIcon} size="md" />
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
                <h2 className="text-sm font-semibold">{editingId ? 'Edit preset' : 'New preset'}</h2>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Preset name (e.g. Nvim clean)"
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
                  <Button variant="outline" onClick={() => setShowCreate(false)}>
                    Cancel
                  </Button>
                  <Button onClick={handleSave} disabled={!name.trim()}>
                    <Icon icon={CheckIcon} className="mr-1" size="md" />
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
