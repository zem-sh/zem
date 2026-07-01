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
    setRemote(EMPTY_REMOTE)
  }, [])

  const listDirectory = useCallback(
    async (path: string) => {
      if (remote.type === 'local') {
        return invoke<import('../types').FileEntry[]>('list_directory', { path })
      }
      throw new Error('Remote file browsing not yet supported. Coming soon via addon.')
    },
    [remote],
  )

  const readFile = useCallback(
    async (_path: string) => {
      throw new Error('Remote file reading not yet supported. Coming soon via addon.')
    },
    [remote],
  )

  const writeFile = useCallback(
    async (_path: string, _data: string) => {
      throw new Error('Remote file writing not yet supported. Coming soon via addon.')
    },
    [remote],
  )

  const deleteEntry = useCallback(
    async (path: string) => {
      if (remote.type === 'local') {
        return invoke('delete_entry', { path })
      }
      throw new Error('Remote file deletion not yet supported. Coming soon via addon.')
    },
    [remote],
  )

  const renameEntry = useCallback(
    async (oldPath: string, newPath: string) => {
      if (remote.type === 'local') {
        return invoke('rename_entry', { oldPath, newPath })
      }
      throw new Error('Remote file rename not yet supported. Coming soon via addon.')
    },
    [remote],
  )

  const createEntry = useCallback(
    async (path: string, isDir: boolean) => {
      if (remote.type === 'local') {
        return invoke('create_entry', { path, isDir })
      }
      throw new Error('Remote file creation not yet supported. Coming soon via addon.')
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
