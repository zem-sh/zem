import { useState, useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { adminApi, addonApi, type AdminUser } from '@/lib/api'
import { useToast } from '@/components/toast-provider'
import { DialogLayout, type DialogNavItem } from '../dialog-layout'
import { ServerLogs } from '../server-logs'
import { UsersPanel } from './users'
import { AddonsPanel } from './addons'
import { PresetsPanel } from './presets'
import { ServerInfoPanel } from './server-info'
import { DatabasePanel } from './database'
import { ActionPanel } from './action'
import { CollectionsPanel } from './collections'
import { WorkspacesPanel } from './workspaces'
import { useWorkspaces } from '@/lib/queries'

interface AdminDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  serverAddress: string
  serverUuid: string
  initialTab?: string
  initialWorkspaceId?: number
}

const STATIC_NAV: DialogNavItem[] = [
  { value: 'info', label: 'Server' },
  { value: 'users', label: 'Users' },
  { value: 'addons', label: 'Add-ons' },
  { value: 'actions', label: 'Actions' },
  { value: 'collections', label: 'Collections' },
  { value: 'presets', label: 'Presets' },
  { value: 'database', label: 'Database' },
  { value: 'logs', label: 'Logs' },
]

export function AdminDialog({ open, onOpenChange, serverAddress, serverUuid, initialTab, initialWorkspaceId }: AdminDialogProps) {
  const { showToast } = useToast()
  const { data: workspaces = [] } = useWorkspaces(open)
  const [tab, setTab] = useState<string>(initialTab === 'workspaces' ? 'info' : (initialTab || 'info'))
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(false)

  // Shared cache key with the sidebar and every install/uninstall/update
  // invalidation, so the dialog list refreshes after an operation.
  const { data: addons = [], isPending: addonsPending } = useQuery({
    queryKey: ['addons'],
    queryFn: () => addonApi.listInstalled(),
    enabled: open,
  })

  useEffect(() => {
    if (!open) return
    loadData()
  }, [open])

  // Once workspaces load, resolve an initial "workspaces" tab into a specific workspace tab
  useEffect(() => {
    if (!open || initialTab !== 'workspaces' || tab.startsWith('workspace:')) return
    if (initialWorkspaceId && workspaces.some((w: any) => w.id === initialWorkspaceId)) {
      setTab(`workspace:${initialWorkspaceId}`)
    } else if (workspaces.length > 0) {
      setTab(`workspace:${workspaces[0].id}`)
    }
  }, [open, initialTab, initialWorkspaceId, workspaces, tab])

  const workspaceNav: DialogNavItem[] = useMemo(() => {
    return workspaces.map((w: any) => ({
      value: `workspace:${w.id}`,
      label: w.name,
      section: 'Workspaces',
    }))
  }, [workspaces])

  const adminNav = useMemo(() => [...STATIC_NAV, ...workspaceNav], [workspaceNav])

  const loadData = async () => {
    setLoading(true)
    try {
      const usersList = await adminApi.listUsers()
      setUsers(usersList)
    } catch (e: any) {
      showToast({
        title: 'Failed to load data',
        description: e?.message || 'Could not fetch admin data',
        status: 'error',
      })
    } finally {
      setLoading(false)
    }
  }

  const handleAddUser = async (username: string, role: string) => {
    try {
      await adminApi.addUser(username, role)
      showToast({ title: 'User added', description: `User "${username}" created`, status: 'success' })
      await loadData()
    } catch (e: any) {
      showToast({
        title: 'Failed to add user',
        description: e?.message || 'Could not create user',
        status: 'error',
      })
    }
  }

  const handleRemoveUser = async (identifier: string) => {
    try {
      await adminApi.removeUser(identifier)
      showToast({ title: 'User removed', description: `User "${identifier}" deleted`, status: 'success' })
      await loadData()
    } catch (e: any) {
      showToast({
        title: 'Failed to remove user',
        description: e?.message || 'Could not delete user',
        status: 'error',
      })
    }
  }

  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Server Settings"
      subtitle={serverAddress}
      navItems={adminNav}
      activeTab={tab}
      onTabChange={setTab}
      loading={loading || addonsPending}
    >
      {tab.startsWith('workspace:') ? (
        <WorkspacesPanel workspaceId={Number(tab.slice('workspace:'.length))} />
      ) : tab === 'users' ? (
        <UsersPanel
          users={users}
          currentUserUuid={serverUuid}
          onAdd={handleAddUser}
          onRemove={handleRemoveUser}
        />
      ) : tab === 'info' ? (
        <ServerInfoPanel />
      ) : tab === 'database' ? (
        <DatabasePanel />
      ) : tab === 'logs' ? (
        <ServerLogs />
      ) : tab === 'presets' ? (
        <PresetsPanel />
        ) : tab === 'actions' ? (
                <ActionPanel />
      ) : tab === 'collections' ? (
        <CollectionsPanel addons={addons} />
      ) : (
        <AddonsPanel addons={addons} />
      )}
    </DialogLayout>
  )
}
