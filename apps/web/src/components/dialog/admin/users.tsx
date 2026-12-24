import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { CheckIcon, MoreHorizontalIcon, PlusIcon } from '@hugeicons/core-free-icons'
import { type AdminUser } from '@/lib/api'
import { DialogSection } from '../shared'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Field, FieldLabel, Icon, Input, Popover, PopoverArrow, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@zem-sh/ui'

function roleLabel(role: string): string {
  switch (role) {
    case 'admin':
      return 'Admin'
    case 'read_only':
      return 'Read Only'
    case 'user':
      return 'User'
    default:
      return role
  }
}

interface UsersPanelProps {
  users: AdminUser[]
  currentUserUuid: string
  onAdd: (username: string, role: string) => Promise<void>
  onRemove: (id: string) => Promise<void>
}

export function UsersPanel({ users, currentUserUuid, onAdd, onRemove }: UsersPanelProps) {
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)

  const form = useForm({
    defaultValues: {
      username: '',
      role: 'user',
    },
    onSubmit: async ({ value }) => {
      if (!value.username.trim()) return
      setAdding(true)
      try {
        await onAdd(value.username.trim(), value.role)
        form.reset()
        setOpen(false)
      } finally {
        setAdding(false)
      }
    },
  })

  return (
    <DialogSection
      title="USERS"
      itemId="admin-users"
      firstSection
      description="Devices and pairing live under Access."
      actions={
        <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) form.reset() }}>
          <PopoverTrigger render={<Button variant="ghost" />}>
            <Icon icon={PlusIcon} size="md" /> Add User
          </PopoverTrigger>
          <PopoverContent align="start" sideOffset={6} className="w-72 p-2">
            <PopoverArrow />
            <form
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                form.handleSubmit()
              }}
              className="space-y-3"
            >
              <div className="space-y-0.5">
                <PopoverTitle className="text-sm font-medium">Add user</PopoverTitle>
                <PopoverDescription className="text-xs">
                  Create a local account for this server.
                </PopoverDescription>
              </div>
              <div className="space-y-1.5">
                <Field orientation="vertical" className="gap-1">
                  <FieldLabel>Username</FieldLabel>
                  <form.Field
                    name="username"
                    children={(field) => (
                      <Input
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value)}
                        onBlur={field.handleBlur}
                        placeholder="e.g. alice"
                        autoFocus
                      />
                    )}
                  />
                </Field>
                <Field orientation="vertical" className="gap-1">
                  <FieldLabel>Role</FieldLabel>
                  <form.Field
                    name="role"
                    children={(field) => (
                      <Select value={field.state.value} onValueChange={(v: string) => field.handleChange(v)}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="user">User</SelectItem>
                          <SelectItem value="admin">Admin</SelectItem>
                          <SelectItem value="read_only">Read Only</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </Field>
              </div>
              <div className="flex justify-end gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-3"
                  onClick={() => { setOpen(false); form.reset() }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  className="h-8 px-3"
                  disabled={adding || !form.state.values.username.trim()}
                >
                  {adding ? <LoadingIndicator size="sm" /> : <Icon icon={CheckIcon} size="sm" />}
                  {adding ? 'Creating...' : 'Create user'}
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      }
    >
      {users.length === 0 ? (
        <p className="px-2 py-2 text-xs text-muted-foreground">No users configured.</p>
      ) : (
        <div className="space-y-0.5">
          {users.map(user => (
            <div
              key={user.uuid}
              data-dialog-item={`admin-user:${user.uuid}`}
              className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted/40"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-xs font-medium text-muted-foreground">
                {user.username.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm leading-5">{user.username}</span>
                  {user.uuid === currentUserUuid && (
                    <span className="shrink-0 rounded bg-muted/60 px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground">
                      you
                    </span>
                  )}
                </div>
                <span className="block truncate font-mono text-[10px] leading-snug text-muted-foreground opacity-70">
                  {user.uuid}
                </span>
              </div>
              <span
                className={
                  user.role === 'admin'
                    ? 'shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] leading-none text-primary'
                    : 'shrink-0 rounded bg-muted/60 px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground'
                }
              >
                {roleLabel(user.role)}
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon" title="User actions" aria-label={`Actions for ${user.username}`} />}>
                  <Icon icon={MoreHorizontalIcon} size="md" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {user.uuid !== currentUserUuid && (
                    <DropdownMenuItem onClick={() => onRemove(user.uuid)} className="text-destructive">
                      Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
      )}
    </DialogSection>
  )
}
