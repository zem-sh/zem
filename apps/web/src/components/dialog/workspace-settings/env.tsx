import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Plus, MoreHorizontal } from 'lucide-react'
import { timeAgo } from '@/lib/api'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SettingsSection, SettingsItem, SettingsSeparator } from '../settings/shared'

interface EnvVar {
  key: string
  value: string
  environment: string
  created_at: string
  updated_at: string
}

interface EnvVarsTabProps {
  vars: EnvVar[]
  loading: boolean
  onAdd: (key: string, value: string, environment: string) => void
  onUpdate: (idx: number, v: EnvVar) => void
  onRemove: (idx: number) => void
  onSave: (idx: number) => void
  environment?: string
}

export function EnvVarsTab({ vars, loading, onAdd, onUpdate, onRemove, onSave, environment = 'development' }: EnvVarsTabProps) {
  const [showForm, setShowForm] = useState(false)
  const [editingIdx, setEditingIdx] = useState<number | null>(null)

  const form = useForm({
    defaultValues: {
      key: '',
      value: '',
      environment: environment,
    },
    onSubmit: async ({ value }) => {
      if (!value.key.trim()) return
      if (editingIdx !== null) {
        const original = vars[editingIdx]
        onUpdate(editingIdx, {
          key: value.key,
          value: value.value,
          environment: value.environment,
          created_at: original.created_at,
          updated_at: original.updated_at,
        })
        onSave(editingIdx)
      } else {
        onAdd(value.key, value.value, value.environment)
      }
      closeForm()
    },
  })

  const openAdd = () => {
    setEditingIdx(null)
    form.reset()
    form.setFieldValue('environment', environment)
    setShowForm(true)
  }

  const openEdit = (idx: number, v: EnvVar) => {
    setEditingIdx(idx)
    form.setFieldValue('key', v.key)
    form.setFieldValue('value', v.value)
    form.setFieldValue('environment', v.environment)
    setShowForm(true)
  }

  const closeForm = () => {
    setShowForm(false)
    setEditingIdx(null)
    form.reset()
  }

  if (loading) {
    return <div className="p-4 text-center text-muted-foreground text-xs">Loading environment variables...</div>
  }

  return (
    <div className="space-y-2">
      <SettingsSection title="ENVIRONMENT VARIABLES">
        {vars.length === 0 && (
          <p className="text-xs text-muted-foreground p-2">No environment variables configured.</p>
        )}
        {vars.map((v, i) => (
          <div key={i}>
            {i > 0 && <SettingsSeparator />}
            <SettingsItem label={v.key} description={`${v.value} — ${v.environment}`}>
              <div className="flex items-center gap-1">
                <span className="text-[10px] text-muted-foreground mr-2">{timeAgo(v.updated_at)}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger>
                    <Button variant="ghost" size="icon-xs">
                      <MoreHorizontal className="size-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => openEdit(i, v)}>
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onRemove(i)} className="text-destructive">
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </SettingsItem>
          </div>
        ))}
      </SettingsSection>
      <div>
        <Button variant="ghost" size="sm" onClick={openAdd} className="gap-1.5">
          <Plus className="size-3.5" /> Add Variable
        </Button>
      </div>

      {showForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            form.handleSubmit()
          }}
          className="bg-background p-4 gap-4 rounded-2xl space-y-2 flex"
        >
          <div className="flex-1 space-y-4">
            <div className="flex items-center justify-between">
              <span>Key</span>
              <form.Field
                name="key"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. DATABASE_URL"
                    className="w-45 font-mono text-xs"
                  />
                )}
              />
            </div>
            <div className="flex items-center justify-between">
              <span>Value</span>
              <form.Field
                name="value"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. postgres://localhost:5432/mydb"
                    className="w-45 font-mono text-xs"
                  />
                )}
              />
            </div>
          </div>
          <div className="flex-1 gap-4 flex flex-col justify-between">
            <div className="flex flex-col gap-2">
              <span>Environment</span>
              <form.Field
                name="environment"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. development"
                    className="w-45"
                  />
                )}
              />
            </div>
            <div className="flex gap-2 bg-background justify-end">
              <Button type="button" className="w-32" variant="outline" onClick={closeForm}>Cancel</Button>
              <Button
                type="submit"
                className="w-32"
                disabled={!form.state.values.key.trim()}
              >
                Save
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
