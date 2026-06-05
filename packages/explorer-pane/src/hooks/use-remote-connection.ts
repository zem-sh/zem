import { useState, useCallback } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type {
  RemoteConnectionType,
  RemoteConnectionConfig,
  RemoteFileEntry,
} from '../types'

export interface RemoteState {
  type: RemoteConnectionType
  connectionId: string | null
  config: RemoteConnectionConfig | null
  rootPath: string
}

const EMPTY_REMOTE: RemoteState = {
  type: 'local',
  connectionId: null,
  config: null,
  rootPath: '',
}

export function useRemoteConnection() {
  const [remote, setRemote] = useState<RemoteState>(EMPTY_REMOTE)

  const connect = useCallback((config: RemoteConnectionConfig, rootPath: string) => {
    if (config.type === 'local') {
      setRemote(EMPTY_REMOTE)
      return
    }
    setRemote({
      type: config.type,
      connectionId: config.id,
      config,
      rootPath,
    })
  }, [])

  const disconnect = useCallback(async () => {
    if (remote.connectionId) {
      try {
        await invoke('plugin:explorer-pane|disconnect_remote', {
          connectionId: remote.connectionId,
        })
      } catch {}
    }
    setRemote(EMPTY_REMOTE)
  }, [remote.connectionId])

  const listDirectory = useCallback(
    async (path: string) => {
      if (remote.type === 'local') {
        return invoke<import('../types').FileEntry[]>('list_directory', { path })
      }
      const entries = await invoke<RemoteFileEntry[]>(
        'plugin:explorer-pane|remote_list_directory',
        { connectionId: remote.connectionId, path },
      )
      // Adapt RemoteFileEntry to FileEntry for display compatibility
      return entries.map((e) => ({
        name: e.name,
        path: e.path,
        is_dir: e.is_dir,
        is_symlink: false,
        size: e.size,
        modified: e.modified,
        permissions: undefined,
      }))
    },
    [remote],
  )

  const readFile = useCallback(
    async (path: string) => {
      if (remote.type === 'local') {
        throw new Error('readFile not supported for local')
      }
      return invoke<string>('plugin:explorer-pane|remote_read_file', {
        connectionId: remote.connectionId,
        path,
      })
    },
    [remote],
  )

  const writeFile = useCallback(
    async (path: string, data: string) => {
      if (remote.type === 'local') {
        throw new Error('writeFile not supported for local')
      }
      return invoke('plugin:explorer-pane|remote_write_file', {
        connectionId: remote.connectionId,
        path,
        data,
      })
    },
    [remote],
  )

  const deleteEntry = useCallback(
    async (path: string) => {
      if (remote.type === 'local') {
        return invoke('delete_entry', { path })
      }
      return invoke('plugin:explorer-pane|remote_delete_entry', {
        connectionId: remote.connectionId,
        path,
      })
    },
    [remote],
  )

  const renameEntry = useCallback(
    async (oldPath: string, newPath: string) => {
      if (remote.type === 'local') {
        return invoke('rename_entry', { oldPath, newPath })
      }
      return invoke('plugin:explorer-pane|remote_rename_entry', {
        connectionId: remote.connectionId,
        oldPath,
        newPath,
      })
    },
    [remote],
  )

  const createEntry = useCallback(
    async (path: string, isDir: boolean) => {
      if (remote.type === 'local') {
        return invoke('create_entry', { path, isDir })
      }
      return invoke('plugin:explorer-pane|remote_create_entry', {
        connectionId: remote.connectionId,
        path,
        isDir,
      })
    },
    [remote],
  )

  return {
    remote,
    connect,
    disconnect,
    listDirectory,
    readFile,
    writeFile,
    deleteEntry,
    renameEntry,
    createEntry,
  }
}
