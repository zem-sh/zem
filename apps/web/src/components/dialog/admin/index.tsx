import { useState, useEffect } from 'react'
import { adminApi, addonApi, type AdminUser, type AddonInfo } from '@/lib/api'
import { useToast } from '@/components/toast-provider'
import { SettingsDialogLayout } from '../settings-dialog-layout'
import { ServerLogs } from '../server-logs'
import { UsersPanel } from './users'
import { AddonsPanel } from './addons'
import { PresetsPanel } from './presets'
import { ServerInfoPanel } from './server-info'
import { DatabasePanel } from './database'
import { UiItemsPanel } from './ui-items'

interface AdminDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  serverAddress: string
  serverUuid: string
}

const adminNav = [
  { value: 'info', label: 'Server Info' },
  { value: 'users', label: 'Users' },
  { value: 'addons', label: 'Add-ons' },
  { value: 'ui-items', label: 'UI Items' },
  { value: 'presets', label: 'Presets' },
  { value: 'database', label: 'Database' },
  { value: 'logs', label: 'Logs' },
]

export function AdminDialog({ open, onOpenChange, serverAddress, serverUuid }: AdminDialogProps) {
  const { showToast } = useToast()
  const [tab, setTab] = useState('users')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [addons, setAddons] = useState<AddonInfo[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    loadData()
  }, [open])

  const loadData = async () => {
    setLoading(true)
    try {
      const [usersList, addonsList] = await Promise.all([
        adminApi.listUsers(),
        addonApi.listInstalled(),
      ])
      setUsers(usersList)
      setAddons(addonsList)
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
    <SettingsDialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Server Settings"
      subtitle={serverAddress}
      navItems={adminNav}
      activeTab={tab}
      onTabChange={setTab}
      loading={loading}
    >
      {tab === 'users' ? (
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
      ) : tab === 'ui-items' ? (
        <UiItemsPanel addons={addons} />
      ) : (
        <AddonsPanel addons={addons} />
      )}
    </SettingsDialogLayout>
  )
}
