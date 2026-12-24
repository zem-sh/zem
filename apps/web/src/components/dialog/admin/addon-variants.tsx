import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Cancel01Icon, CheckIcon, ChevronRightIcon, Edit03Icon, PlusIcon, TrashIcon } from '@hugeicons/core-free-icons'
import { addonApi, type AddonConfigField, type AddonPaneRef, type AddonPaneVariant } from '@/lib/api'
import { apiFetch } from '@/lib/api-client'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { IconPicker } from '@/components/icon-picker'
import { Accordion } from '@/components/accordion'
import { cn } from '@/lib/utils'
import { AddonConfigSections } from './addon-config-sections'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  Input,
  Switch,
  type PaneIcon,
} from '@zem-sh/ui'

export interface PaneVariantConfig {
  disabled?: Record<string, string[]>
  custom?: Record<string, AddonPaneVariant[]>
}

/**
 * Server-owned settings for one pane of an addon: the addon config fields
 * scoped to that pane plus its launch variants. Opened from the addon's pane
 * tile in Server Settings; saving merges into the latest addon settings blob
 * so other panes' and addon-level values survive.
 */
export function AddonPaneSettingsDialog({
  addonId,
  pane,
  paneTitle,
  paneIcon,
  fields,
  open,
  onOpenChange,
}: {
  addonId: string
  pane: AddonPaneRef | null
  paneTitle: string
  paneIcon?: PaneIcon
  fields: AddonConfigField[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const { data: savedSettings } = useQuery({
    queryKey: ['addon-settings', addonId],
    queryFn: () => addonApi.getSettings(addonId),
    staleTime: 60_000,
    enabled: open,
  })
  const { data: currentUser } = useQuery({
    queryKey: ['current-user'],
    queryFn: async () => {
      const res = await apiFetch<{ data: { role: string } }>('/api/user/info')
      return res.data
    },
    staleTime: 300_000,
  })
  const isAdmin = currentUser?.role === 'admin'

  const [config, setConfig] = useState<PaneVariantConfig | undefined>(undefined)
  const [values, setValues] = useState<Record<string, any>>({})
  const [dirty, setDirty] = useState(false)
  const [variantsOpen, setVariantsOpen] = useState(true)

  useEffect(() => {
    if (!open || savedSettings === undefined) return
    setConfig((savedSettings as { pane_variants?: PaneVariantConfig }).pane_variants)
    const next: Record<string, any> = {}
    for (const field of fields) {
      next[field.name] = (savedSettings as Record<string, any>)[field.name] ?? field.default
    }
    setValues(next)
    setDirty(false)
  }, [open, savedSettings, fields])

  const mutation = useMutation({
    mutationFn: async (payload: { values: Record<string, any>; variants: PaneVariantConfig }) => {
      const current = await addonApi.getSettings(addonId)
      await addonApi.updateSettings(addonId, {
        ...current,
        ...payload.values,
        pane_variants: payload.variants,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['addon-settings', addonId] })
      queryClient.invalidateQueries({ queryKey: ['addons'] })
      setDirty(false)
      onOpenChange(false)
    },
  })

  const variantCount =
    (pane?.variants?.length ?? 0) + (pane ? (config?.custom?.[pane.id]?.length ?? 0) : 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {paneIcon && <Icon icon={paneIcon} size="lg" className="shrink-0 text-muted-foreground" />}
            {paneTitle} settings
          </DialogTitle>
          <DialogDescription className="px-2">
            Settings and launch variants for this pane, stored on the server.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] max-w-full space-y-1.5 overflow-y-auto overflow-x-hidden">
          {pane && (
            <Accordion
              open={variantsOpen}
              onOpenChange={setVariantsOpen}
              className="rounded-xl bg-card"
              triggerClassName="px-2.5 py-2"
              title={
                <div className="flex w-full items-center gap-1.5">
                  <Icon
                    icon={ChevronRightIcon}
                    size="sm"
                    className={cn(
                      'shrink-0 text-muted-foreground transition-transform duration-200',
                      variantsOpen && 'rotate-90',
                    )}
                  />
                  <span className="truncate text-sm font-medium leading-5 text-muted-foreground">Launch variants</span>
                  <span className="ml-auto shrink-0 rounded-md bg-muted/60 px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-muted-foreground">
                    {variantCount}
                  </span>
                </div>
              }
            >
              <div className="p-1">
                {pane && (
                  <AddonVariantsEditor
                    panes={[pane]}
                    value={config}
                    disabled={!isAdmin}
                    hidePaneName
                    onChange={(next) => {
                      setConfig(next)
                      setDirty(true)
                    }}
                  />
                )}
              </div>
            </Accordion>
          )}
          {fields.length > 0 && (
            <AddonConfigSections
              fields={fields}
              values={values}
              disabled={!isAdmin}
              onChange={(name, value) => {
                setValues(prev => ({ ...prev, [name]: value }))
                setDirty(true)
              }}
            />
          )}
          {!isAdmin && (
            <p className="text-[10px] italic text-muted-foreground">Only admin users can change addon settings.</p>
          )}
        </div>
        <DialogFooter>
          {dirty && (
            <span className="mr-auto self-center text-[11px] text-muted-foreground">Unsaved changes</span>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            disabled={!dirty || !isAdmin || mutation.isPending || savedSettings === undefined}
            onClick={() => mutation.mutate({ values, variants: config ?? {} })}
          >
            {mutation.isPending ? 'Saving...' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function formatParams(params: Record<string, unknown>): string {
  return Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(' · ')
}

interface ParamRow {
  key: string
  value: string
}

function ParamEditor({ rows, onChange }: { rows: ParamRow[]; onChange: (rows: ParamRow[]) => void }) {
  const setRow = (index: number, patch: Partial<ParamRow>) => {
    onChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-sm leading-5">Launch parameters</span>
        <span className="text-xs text-muted-foreground">
          {rows.length > 0 ? `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}` : 'Optional'}
        </span>
      </div>
      {rows.map((row, index) => (
        <div key={index} className="flex items-center gap-1.5">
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
          <Button
            variant="ghost"
            size="icon"
            title="Remove parameter"
            aria-label="Remove parameter"
            className="shrink-0 text-muted-foreground hover:text-red-700 dark:hover:text-red-400"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <Icon icon={Cancel01Icon} size="md" />
          </Button>
        </div>
      ))}
      <Button variant="outline" onClick={() => onChange([...rows, { key: '', value: '' }])} className="w-full">
        <Icon icon={PlusIcon} size="md" />
        Add parameter
      </Button>
    </div>
  )
}

function VariantRow({
  variant,
  kind,
  children,
}: {
  variant: AddonPaneVariant
  kind: 'Extension' | 'Custom'
  children: ReactNode
}) {
  const params = formatParams(variant.params)
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-background/60">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-background/70 text-sm font-medium text-muted-foreground">
          {variant.icon ? renderIconOrEmoji(variant.icon, null) : variant.title.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm leading-5">{variant.title}</span>
            <span className="shrink-0 rounded bg-background/70 px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground">
              {kind}
            </span>
          </div>
          <span className="block truncate text-xs leading-snug text-muted-foreground">
            {variant.description || params || 'No launch parameters'}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </div>
  )
}

function withoutKey<T>(map: Record<string, T>, key: string): Record<string, T> {
  const next = { ...map }
  delete next[key]
  return next
}

/**
 * Variant settings for every pane an addon provides that declares variants
 * (or already has custom ones). Works on the addon's settings blob
 * (`pane_variants`), so the server owns the effective list.
 */
export function AddonVariantsEditor({
  panes,
  value,
  onChange,
  disabled = false,
  hidePaneName = false,
}: {
  panes: AddonPaneRef[]
  value?: PaneVariantConfig
  onChange: (value: PaneVariantConfig) => void
  disabled?: boolean
  hidePaneName?: boolean
}) {
  const disabledMap = value?.disabled ?? {}
  const customMap = value?.custom ?? {}

  const [formPaneId, setFormPaneId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState('')
  const [rows, setRows] = useState<ParamRow[]>([])

  const variantPanes = panes

  const setVariantEnabled = (paneId: string, variantId: string, enabled: boolean) => {
    const current = disabledMap[paneId] ?? []
    const next = enabled
      ? current.filter(id => id !== variantId)
      : Array.from(new Set([...current, variantId]))
    onChange({
      ...value,
      disabled: next.length > 0
        ? { ...disabledMap, [paneId]: next }
        : withoutKey(disabledMap, paneId),
    })
  }

  const startCreate = (paneId: string) => {
    setFormPaneId(paneId)
    setEditingId(null)
    setTitle('')
    setDescription('')
    setIcon('')
    setRows([])
  }

  const startEdit = (paneId: string, variant: AddonPaneVariant) => {
    setFormPaneId(paneId)
    setEditingId(variant.id)
    setTitle(variant.title)
    setDescription(variant.description)
    setIcon(variant.icon)
    setRows(Object.entries(variant.params).map(([key, val]) => ({ key, value: String(val ?? '') })))
  }

  const closeForm = () => {
    setFormPaneId(null)
    setEditingId(null)
  }

  const handleSave = () => {
    if (!formPaneId) return
    const trimmed = title.trim()
    if (!trimmed) return
    const params: Record<string, unknown> = {}
    for (const row of rows) {
      const key = row.key.trim()
      if (key) params[key] = row.value
    }
    const variant: AddonPaneVariant = {
      id: editingId ?? `custom:${crypto.randomUUID()}`,
      title: trimmed,
      icon: icon.trim(),
      description: description.trim(),
      params,
    }
    const current = customMap[formPaneId] ?? []
    const next = editingId
      ? current.map(v => (v.id === variant.id ? variant : v))
      : [...current, variant]
    onChange({ ...value, custom: { ...customMap, [formPaneId]: next } })
    closeForm()
  }

  const removeCustom = (paneId: string, variantId: string) => {
    const next = (customMap[paneId] ?? []).filter(v => v.id !== variantId)
    onChange({
      ...value,
      custom: next.length > 0
        ? { ...customMap, [paneId]: next }
        : withoutKey(customMap, paneId),
    })
  }

  return (
    <div className="space-y-2">
      {variantPanes.map(pane => {
        const declared = pane.variants ?? []
        const off = disabledMap[pane.id] ?? []
        const custom = customMap[pane.id] ?? []
        const editingHere = formPaneId === pane.id
        const isEmpty = declared.length === 0 && custom.length === 0
        return (
          <div key={pane.id} className="space-y-2">
            {!hidePaneName && (
              <h4 className="px-1 text-xs font-medium text-muted-foreground uppercase tracking-wide">{pane.name}</h4>
            )}
            {isEmpty && !editingHere ? (
              <div className="rounded-xl bg-muted/40 px-3 py-5 text-center text-xs text-muted-foreground">
                No variants yet — add one below.
              </div>
            ) : (
              <div className="space-y-0.5 rounded-xl bg-muted/40 p-1">
                {declared.map(variant => (
                  <VariantRow key={variant.id} variant={variant} kind="Extension">
                    <Switch
                      checked={!off.includes(variant.id)}
                      disabled={disabled}
                      onCheckedChange={(checked) => setVariantEnabled(pane.id, variant.id, checked)}
                    />
                  </VariantRow>
                ))}
                {custom.map(variant => (
                  <VariantRow key={variant.id} variant={variant} kind="Custom">
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={disabled}
                      title="Edit variant"
                      aria-label={`Edit ${variant.title}`}
                      onClick={() => startEdit(pane.id, variant)}
                    >
                      <Icon icon={Edit03Icon} size="md" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={disabled}
                      title="Remove variant"
                      aria-label={`Remove ${variant.title}`}
                      className="text-muted-foreground hover:text-red-700 dark:hover:text-red-400"
                      onClick={() => removeCustom(pane.id, variant.id)}
                    >
                      <Icon icon={TrashIcon} size="md" />
                    </Button>
                  </VariantRow>
                ))}
              </div>
            )}
            {editingHere ? (
              <div className="space-y-3 rounded-xl bg-muted/40 p-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-background/70 text-sm font-medium text-muted-foreground">
                    {icon ? renderIconOrEmoji(icon, null) : <Icon icon={PlusIcon} size="sm" />}
                  </span>
                  <span className="text-sm font-medium">{editingId ? 'Edit variant' : 'New variant'}</span>
                </div>
                <div className="space-y-1">
                  <span className="px-0.5 text-xs text-muted-foreground">Name</span>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Claude with plan mode"
                    autoFocus
                    onKeyDown={(e) => { if (e.key === 'Enter') handleSave() }}
                  />
                </div>
                <div className="space-y-1">
                  <span className="px-0.5 text-xs text-muted-foreground">Description</span>
                  <Input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 px-0.5">
                  <div className="min-w-0">
                    <div className="text-sm leading-5">Icon</div>
                    <p className="text-xs leading-snug text-muted-foreground">Shown beside the variant name.</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <IconPicker value={icon || null} onSelect={(next) => setIcon(next ?? '')} align="end">
                      <span
                        title="Choose icon"
                        className="flex h-9 items-center gap-2 rounded-md bg-muted px-3 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                      >
                        <span className="flex size-4 shrink-0 items-center justify-center">
                          {icon ? renderIconOrEmoji(icon, null) : <Icon icon={PlusIcon} size="md" />}
                        </span>
                        <span className={cn('max-w-32 truncate', icon && 'text-foreground')}>
                          {icon ? icon.replace(/^(nerd|dev|emoji):/, '') : 'Choose icon'}
                        </span>
                      </span>
                    </IconPicker>
                    {icon && (
                      <Button variant="ghost" size="icon" title="Clear icon" aria-label="Clear icon" onClick={() => setIcon('')}>
                        <Icon icon={Cancel01Icon} size="md" />
                      </Button>
                    )}
                  </div>
                </div>
                <ParamEditor rows={rows} onChange={setRows} />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={closeForm}>
                    Cancel
                  </Button>
                  <Button onClick={handleSave} disabled={!title.trim()}>
                    <Icon icon={CheckIcon} size="md" />
                    {editingId ? 'Save changes' : 'Save variant'}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="outline"
                disabled={disabled}
                onClick={() => startCreate(pane.id)}
                className="w-full text-muted-foreground hover:text-foreground"
              >
                <Icon icon={PlusIcon} size="md" />
                Add variant
              </Button>
            )}
          </div>
        )
      })}
    </div>
  )
}
