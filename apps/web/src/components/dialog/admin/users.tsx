import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { HugeiconsIcon } from '@hugeicons/react'
import { MoreHorizontalIcon, PlusIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { type AdminUser } from '@/lib/api'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DialogSection, DialogSeparator } from '../shared'
import { LoadingIndicator } from '@/components/loading-indicator'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  PopoverHeader,
  PopoverTitle,
  PopoverArrow,
  PopoverFooter,
} from '@/components/ui/popover'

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
      className="mb-2"
      title="USERS"
      actions={
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={<Button variant="ghost" />}>
            <HugeiconsIcon icon={PlusIcon} className="size-3.5" /> Add User
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0 gap-0">
            <PopoverArrow />
            <PopoverHeader className="flex-row items-center justify-between border-b border-border p-2.5">
              <PopoverTitle>Add User</PopoverTitle>
            </PopoverHeader>
            <div className="p-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  form.handleSubmit()
                }}
                className="space-y-4"
              >
                <Field orientation="vertical">
                  <FieldLabel>Username</FieldLabel>
                  <form.Field
                    name="username"
                    children={(field) => (
                      <Input
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value)}
                        onBlur={field.handleBlur}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') form.handleSubmit()
                        }}
                        placeholder="e.g. alice"
                        autoFocus
                      />
                    )}
                  />
                </Field>
                <Field orientation="vertical">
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
              </form>
            </div>
            <PopoverFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => { setOpen(false); form.reset() }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={adding || !form.state.values.username.trim()}
                onClick={() => form.handleSubmit()}
              >
                {adding ? <LoadingIndicator size="sm" /> : 'Create'}
              </Button>
            </PopoverFooter>
          </PopoverContent>
        </Popover>
      }
    >
      {users.length === 0 && (
        <p className="text-xs text-muted-foreground p-2">No users configured.</p>
      )}
      {users.length > 0 && (
        <div>
          <div className="flex items-center px-2 py-1 text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
            <span className="w-32">Name</span>
            <span className="w-20">Role</span>
            <span className="flex-1 text-[10px] font-normal normal-case tracking-normal">
              Devices and pairing live under Access
            </span>
            <span className="w-10" />
          </div>
          {users.map((user, i) => (
            <div key={user.uuid}>
              {i > 0 && <DialogSeparator />}
              <div className="flex items-center px-2 py-2">
                <span className="w-32 text-xs font-medium truncate">
                  {user.username}
                  {user.uuid === currentUserUuid && (
                    <span className="text-[10px] text-muted-foreground ml-1">(you)</span>
                  )}
                </span>
                <span className="w-20 text-xs text-muted-foreground">{user.role}</span>
                <span className="flex-1 text-[10px] text-muted-foreground font-mono truncate opacity-60">
                  {user.uuid}
                </span>
                <span className="w-10 flex justify-end">
                  <DropdownMenu>
                    <DropdownMenuTrigger>
                      <Button variant="ghost" size="icon-xs">
                        <HugeiconsIcon icon={MoreHorizontalIcon} className="size-3" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {user.uuid !== currentUserUuid && (
                        <DropdownMenuItem onClick={() => onRemove(user.uuid)} className="text-destructive">
                          Delete
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </DialogSection>
  )
}
