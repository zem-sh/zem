import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Plus, MoreHorizontal, Check } from 'lucide-react'
import { timeAgo, type Environment } from '@/lib/api'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SettingsSection, SettingsItem, SettingsSeparator } from '../settings/shared'

interface EnvironmentsTabProps {
  environments: Environment[]
  activeEnvironmentId: number | null
  loading: boolean
  onAdd: (name: string) => void
  onDelete: (id: number) => void
  onSetActive: (id: number) => void
}

export function EnvironmentsTab({
  environments,
  activeEnvironmentId,
  loading,
  onAdd,
  onDelete,
  onSetActive,
}: EnvironmentsTabProps) {
  const [showForm, setShowForm] = useState(false)

  const form = useForm({
    defaultValues: {
      name: '',
    },
    onSubmit: async ({ value }) => {
      if (!value.name.trim()) return
      onAdd(value.name.trim())
      form.reset()
      setShowForm(false)
    },
  })

  if (loading) {
    return <div className="p-4 text-center text-muted-foreground text-xs">Loading environments...</div>
  }

  return (
    <div className="space-y-2">
      <SettingsSection title="ENVIRONMENTS">
        {environments.length === 0 && (
          <p className="text-xs text-muted-foreground p-2">No environments configured.</p>
        )}
        {environments.map((env, i) => (
          <div key={env.id}>
            {i > 0 && <SettingsSeparator />}
            <SettingsItem
              label={env.name}
              description={env.id === activeEnvironmentId ? 'Active' : ''}
            >
              <div className="flex items-center gap-1">
                {env.id === activeEnvironmentId && (
                  <Check className="size-3.5 text-green-500 mr-1" />
                )}
                <span className="text-[10px] text-muted-foreground mr-2">{timeAgo(env.updated_at)}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger>
                    <Button variant="ghost" size="icon-xs">
                      <MoreHorizontal className="size-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {env.id !== activeEnvironmentId && (
                      <DropdownMenuItem onClick={() => onSetActive(env.id)}>
                        Set as Active
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => onDelete(env.id)} className="text-destructive">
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
        <Button variant="ghost" size="sm" onClick={() => setShowForm(!showForm)} className="gap-1.5">
          <Plus className="size-3.5" /> Add Environment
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
              <span>Name</span>
              <form.Field
                name="name"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. staging, production"
                    className="w-45 font-mono text-xs"
                    autoFocus
                  />
                )}
              />
            </div>
          </div>
          <div className="flex gap-2 bg-background justify-end">
            <Button
              type="button"
              className="w-32"
              variant="outline"
              onClick={() => { setShowForm(false); form.reset() }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="w-32"
              disabled={!form.state.values.name.trim()}
            >
              Create
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
