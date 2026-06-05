import { useState, useEffect, useCallback } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { X, Plus, Trash2, Folder, Server, Cloud } from 'lucide-react'
import type { RemoteConnectionConfig, SftpConnectionConfig, S3ConnectionConfig } from '../types'
import { cn } from '../utils'

interface ConnectionDialogProps {
  open: boolean
  onClose: () => void
  onConnect: (config: RemoteConnectionConfig, rootPath: string) => void
}

type Tab = 'local' | 'sftp' | 's3'

export function ConnectionDialog({ open, onClose, onConnect }: ConnectionDialogProps) {
  const [tab, setTab] = useState<Tab>('local')
  const [savedConnections, setSavedConnections] = useState<RemoteConnectionConfig[]>([])
  const [editing, setEditing] = useState<RemoteConnectionConfig | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // SFTP form state
  const [sftpLabel, setSftpLabel] = useState('')
  const [sftpHost, setSftpHost] = useState('')
  const [sftpPort, setSftpPort] = useState('22')
  const [sftpUser, setSftpUser] = useState('')
  const [sftpKeyPath, setSftpKeyPath] = useState('')
  const [sftpPassword, setSftpPassword] = useState('')

  // S3 form state
  const [s3Label, setS3Label] = useState('')
  const [s3Bucket, setS3Bucket] = useState('')
  const [s3Region, setS3Region] = useState('us-east-1')
  const [s3Endpoint, setS3Endpoint] = useState('')
  const [s3AccessKey, setS3AccessKey] = useState('')
  const [s3SecretKey, setS3SecretKey] = useState('')
  const [s3ForcePathStyle, setS3ForcePathStyle] = useState(false)

  useEffect(() => {
    if (!open) return
    invoke<RemoteConnectionConfig[]>('plugin:explorer-pane|load_remote_connections')
      .then(setSavedConnections)
      .catch(() => setSavedConnections([]))
  }, [open])

  const resetSftpForm = () => {
    setSftpLabel('')
    setSftpHost('')
    setSftpPort('22')
    setSftpUser('')
    setSftpKeyPath('')
    setSftpPassword('')
    setEditing(null)
  }

  const resetS3Form = () => {
    setS3Label('')
    setS3Bucket('')
    setS3Region('us-east-1')
    setS3Endpoint('')
    setS3AccessKey('')
    setS3SecretKey('')
    setS3ForcePathStyle(false)
    setEditing(null)
  }

  const loadSftpConfig = (config: SftpConnectionConfig) => {
    setSftpLabel(config.label)
    setSftpHost(config.host)
    setSftpPort(String(config.port))
    setSftpUser(config.user)
    setSftpKeyPath(config.key_path || '')
    setSftpPassword(config.password || '')
    setEditing(config)
  }

  const loadS3Config = (config: S3ConnectionConfig) => {
    setS3Label(config.label)
    setS3Bucket(config.bucket)
    setS3Region(config.region)
    setS3Endpoint(config.endpoint || '')
    setS3AccessKey(config.access_key)
    setS3SecretKey(config.secret_key)
    setS3ForcePathStyle(config.force_path_style)
    setEditing(config)
  }

  const generateId = () => crypto.randomUUID()

  const saveConnections = async (configs: RemoteConnectionConfig[]) => {
    setSavedConnections(configs)
    await invoke('plugin:explorer-pane|save_remote_connections', { connections: configs })
  }

  const handleConnectSftp = async () => {
    setConnecting(true)
    setError(null)
    try {
      const id = editing?.type === 'sftp' ? editing.id : generateId()
      const config: SftpConnectionConfig = {
        type: 'sftp',
        id,
        label: sftpLabel || `${sftpUser}@${sftpHost}`,
        host: sftpHost,
        port: parseInt(sftpPort) || 22,
        user: sftpUser,
        key_path: sftpKeyPath || undefined,
        password: sftpPassword || undefined,
      }

      await invoke<string>('plugin:explorer-pane|connect_sftp', { config })

      let rootPath: string
      try {
        rootPath = await invoke<string>('plugin:explorer-pane|remote_exec', {
          connectionId: id,
          command: '',
        })
        if (!rootPath) rootPath = '/'
      } catch {
        rootPath = '/'
      }

      // Save to connections list
      const exists = savedConnections.findIndex(c => c.type === 'sftp' && c.id === id)
      const updated = [...savedConnections]
      if (exists >= 0) {
        updated[exists] = config
      } else {
        updated.push(config)
      }
      await saveConnections(updated)

      onConnect(config, rootPath)
      onClose()
    } catch (e) {
      setError(String(e))
    } finally {
      setConnecting(false)
    }
  }

  const handleConnectS3 = async () => {
    setConnecting(true)
    setError(null)
    try {
      const id = editing?.type === 's3' ? editing.id : generateId()
      const config: S3ConnectionConfig = {
        type: 's3',
        id,
        label: s3Label || s3Bucket,
        bucket: s3Bucket,
        region: s3Region,
        endpoint: s3Endpoint || undefined,
        access_key: s3AccessKey,
        secret_key: s3SecretKey,
        force_path_style: s3ForcePathStyle,
      }

      await invoke<string>('plugin:explorer-pane|connect_s3', { config })

      const rootPath = ''

      const exists = savedConnections.findIndex(c => c.type === 's3' && c.id === id)
      const updated = [...savedConnections]
      if (exists >= 0) {
        updated[exists] = config
      } else {
        updated.push(config)
      }
      await saveConnections(updated)

      onConnect(config, rootPath)
      onClose()
    } catch (e) {
      setError(String(e))
    } finally {
      setConnecting(false)
    }
  }

  const handleDeleteSaved = async (config: RemoteConnectionConfig) => {
    const updated = savedConnections.filter(c => c.id !== config.id)
    await saveConnections(updated)
    if (editing?.id === config.id) {
      if (config.type === 'sftp') resetSftpForm()
      else resetS3Form()
    }
  }

  const handleConnectSaved = async (config: RemoteConnectionConfig) => {
    setConnecting(true)
    setError(null)
    try {
      if (config.type === 'sftp') {
        await invoke<string>('plugin:explorer-pane|connect_sftp', { config })
        let rootPath: string
        try {
          rootPath = await invoke<string>('plugin:explorer-pane|remote_exec', {
            connectionId: config.id,
            command: '',
          })
          if (!rootPath) rootPath = '/'
        } catch {
          rootPath = '/'
        }
        onConnect(config, rootPath)
      } else {
        await invoke<string>('plugin:explorer-pane|connect_s3', { config })
        onConnect(config, '')
      }
      onClose()
    } catch (e) {
      setError(String(e))
    } finally {
      setConnecting(false)
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-background border border-border rounded-lg shadow-lg w-[520px] max-h-[80vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h2 className="text-sm font-semibold">Open Location</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-accent">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border">
          {(['local', 'sftp', 's3'] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => { setTab(t); setError(null); setEditing(null) }}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors',
                tab === t
                  ? 'border-b-2 border-primary text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t === 'local' && <Folder className="w-3.5 h-3.5" />}
              {t === 'sftp' && <Server className="w-3.5 h-3.5" />}
              {t === 's3' && <Cloud className="w-3.5 h-3.5" />}
              {t.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {error && (
            <div className="mb-3 p-2 text-xs text-red-400 bg-red-400/10 rounded border border-red-400/20">
              {error}
            </div>
          )}

          {tab === 'local' && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Browse local files on this machine.
              </p>
              <button
                onClick={() => { onConnect({ type: 'local', id: '', label: 'Local' }, '') ; onClose() }}
                className="w-full px-3 py-2 text-xs text-left rounded border border-border hover:bg-accent transition-colors"
              >
                Open Local Explorer
              </button>

              {savedConnections.filter(c => c.type === 'sftp' || c.type === 's3').length > 0 && (
                <div className="mt-4">
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-2">
                    Saved Connections
                  </p>
                  <div className="space-y-1">
                    {savedConnections
                      .filter(c => c.type === 'sftp' || c.type === 's3')
                      .map((config) => (
                        <div
                          key={config.id}
                          className="flex items-center gap-2 px-3 py-2 rounded border border-border hover:bg-accent group"
                        >
                          <button
                            onClick={() => handleConnectSaved(config)}
                            disabled={connecting}
                            className="flex-1 flex items-center gap-2 text-xs text-left"
                          >
                            {config.type === 'sftp' ? (
                              <Server className="w-3.5 h-3.5 text-muted-foreground" />
                            ) : (
                              <Cloud className="w-3.5 h-3.5 text-muted-foreground" />
                            )}
                            <span>{config.label}</span>
                            <span className="text-muted-foreground">
                              {config.type === 'sftp'
                                ? `${config.user}@${config.host}:${config.port}`
                                : `${config.bucket}/${config.region}`}
                            </span>
                          </button>
                          <button
                            onClick={() => {
                              if (config.type === 'sftp') loadSftpConfig(config)
                              else loadS3Config(config)
                              setTab(config.type)
                            }}
                            className="p-1 text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100"
                          >
                            edit
                          </button>
                          <button
                            onClick={() => handleDeleteSaved(config)}
                            className="p-1 text-muted-foreground hover:text-red-400 opacity-0 group-hover:opacity-100"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'sftp' && (
            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Label
                </label>
                <input
                  type="text"
                  value={sftpLabel}
                  onChange={(e) => setSftpLabel(e.target.value)}
                  placeholder="My Server"
                  className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                    Host
                  </label>
                  <input
                    type="text"
                    value={sftpHost}
                    onChange={(e) => setSftpHost(e.target.value)}
                    placeholder="192.168.1.100"
                    className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                    Port
                  </label>
                  <input
                    type="number"
                    value={sftpPort}
                    onChange={(e) => setSftpPort(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  User
                </label>
                <input
                  type="text"
                  value={sftpUser}
                  onChange={(e) => setSftpUser(e.target.value)}
                  placeholder="root"
                  className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Key Path (optional)
                </label>
                <input
                  type="text"
                  value={sftpKeyPath}
                  onChange={(e) => setSftpKeyPath(e.target.value)}
                  placeholder="~/.ssh/id_rsa"
                  className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Password (optional, if no key)
                </label>
                <input
                  type="password"
                  value={sftpPassword}
                  onChange={(e) => setSftpPassword(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <button
                onClick={handleConnectSftp}
                disabled={connecting || !sftpHost || !sftpUser}
                className="w-full px-3 py-2 text-xs font-medium bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {connecting ? 'Connecting...' : editing ? 'Update & Connect' : 'Connect'}
              </button>
            </div>
          )}

          {tab === 's3' && (
            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Label
                </label>
                <input
                  type="text"
                  value={s3Label}
                  onChange={(e) => setS3Label(e.target.value)}
                  placeholder="My Bucket"
                  className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Bucket Name
                </label>
                <input
                  type="text"
                  value={s3Bucket}
                  onChange={(e) => setS3Bucket(e.target.value)}
                  placeholder="my-bucket"
                  className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                    Region
                  </label>
                  <input
                    type="text"
                    value={s3Region}
                    onChange={(e) => setS3Region(e.target.value)}
                    placeholder="us-east-1"
                    className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                    Endpoint (optional)
                  </label>
                  <input
                    type="text"
                    value={s3Endpoint}
                    onChange={(e) => setS3Endpoint(e.target.value)}
                    placeholder="s3.amazonaws.com"
                    className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Access Key
                </label>
                <input
                  type="text"
                  value={s3AccessKey}
                  onChange={(e) => setS3AccessKey(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Secret Key
                </label>
                <input
                  type="password"
                  value={s3SecretKey}
                  onChange={(e) => setS3SecretKey(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={s3ForcePathStyle}
                  onChange={(e) => setS3ForcePathStyle(e.target.checked)}
                  className="rounded border-border"
                />
                Force path style (for MinIO, DigitalOcean Spaces, etc.)
              </label>
              <button
                onClick={handleConnectS3}
                disabled={connecting || !s3Bucket || !s3AccessKey || !s3SecretKey}
                className="w-full px-3 py-2 text-xs font-medium bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {connecting ? 'Connecting...' : editing ? 'Update & Connect' : 'Connect'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
