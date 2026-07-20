import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Plus, Trash2 } from 'lucide-react'
import { SettingsSection, SettingsItem, SettingsSeparator } from '../settings/shared'

interface TaskDef {
  name: string
  command: string
  description: string
  depends: string[]
}

interface TasksTabProps {
  tasks: TaskDef[]
  loading: boolean
  onAdd: () => void
  onUpdate: (idx: number, task: TaskDef) => void
  onRemove: (idx: number) => void
  onSave: (idx: number) => void
}

export function TasksTab({ tasks, loading, onAdd, onUpdate, onRemove, onSave }: TasksTabProps) {
  const [editingIdx, setEditingIdx] = useState<number | null>(null)

  const form = useForm({
    defaultValues: {
      name: '',
      command: '',
      description: '',
      depends: '',
    },
    onSubmit: async ({ value }) => {
      if (!value.name.trim() || !value.command.trim()) return
      if (editingIdx !== null) {
        const task: TaskDef = {
          name: value.name,
          command: value.command,
          description: value.description,
          depends: value.depends.split(',').map(s => s.trim()).filter(Boolean),
        }
        onUpdate(editingIdx, task)
        onSave(editingIdx)
      }
      setEditingIdx(null)
      form.reset()
    },
  })

  const openAdd = () => {
    setEditingIdx(null)
    form.reset()
    onAdd()
  }

  const openEdit = (idx: number, task: TaskDef) => {
    setEditingIdx(idx)
    form.setFieldValue('name', task.name)
    form.setFieldValue('command', task.command)
    form.setFieldValue('description', task.description)
    form.setFieldValue('depends', task.depends.join(', '))
  }

  if (loading) {
    return <div className="p-4 text-center text-muted-foreground text-xs">Loading tasks...</div>
  }

  return (
    <div className="space-y-2">
      <SettingsSection title="TASKS">
        {tasks.length === 0 && (
          <p className="text-xs text-muted-foreground p-2">No tasks configured.</p>
        )}
        {tasks.map((task, i) => (
          <div key={i}>
            {i > 0 && <SettingsSeparator />}
            <SettingsItem label={task.name || 'Unnamed Task'} description={task.command}>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon-xs" onClick={() => openEdit(i, task)}>
                  Edit
                </Button>
                <Button variant="ghost" size="icon-xs" onClick={() => onRemove(i)}>
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </SettingsItem>
          </div>
        ))}
        <SettingsSeparator />
        <div className="p-2">
          <Button variant="ghost" size="sm" onClick={openAdd} className="gap-1.5">
            <Plus className="size-3.5" /> Add Task
          </Button>
        </div>
      </SettingsSection>

      {editingIdx !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            form.handleSubmit()
          }}
        >
          <SettingsSection title="EDIT TASK">
            <SettingsItem label="Name" description="Unique task identifier">
              <form.Field
                name="name"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="task name"
                    className="w-45"
                  />
                )}
              />
            </SettingsItem>
            <SettingsSeparator />
            <SettingsItem label="Command" description="Shell command to execute">
              <form.Field
                name="command"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. npm run build"
                    className="w-45 font-mono text-xs"
                  />
                )}
              />
            </SettingsItem>
            <SettingsSeparator />
            <SettingsItem label="Description" description="Optional task description">
              <form.Field
                name="description"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="optional description"
                    className="w-45"
                  />
                )}
              />
            </SettingsItem>
            <SettingsSeparator />
            <SettingsItem label="Depends" description="Comma-separated task dependencies">
              <form.Field
                name="depends"
                children={(field) => (
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    placeholder="e.g. build, test"
                    className="w-45"
                  />
                )}
              />
            </SettingsItem>
            <SettingsSeparator />
            <div className="p-2 flex gap-2 justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => { setEditingIdx(null); form.reset() }}>Cancel</Button>
              <Button
                type="submit"
                size="sm"
                disabled={!form.state.values.name.trim() || !form.state.values.command.trim()}
              >
                Save
              </Button>
            </div>
          </SettingsSection>
        </form>
      )}
    </div>
  )
}
