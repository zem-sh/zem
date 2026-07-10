export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function readConfig(): Promise<string | null> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<string>('read_config')
  }
  return localStorage.getItem('zem-config')
}

export async function writeConfig(data: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke('write_config', { data })
  }
  localStorage.setItem('zem-config', data)
}

export async function openFileDialog(options?: {
  multiple?: boolean
  filters?: Array<{ name: string; extensions: string[] }>
}): Promise<string | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const file = await open({
      multiple: options?.multiple ?? false,
      filters: options?.filters,
    })
    return file as string | null
  }

  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (options?.filters) {
      input.accept = options.filters
        .flatMap((f) => f.extensions.map((e) => `.${e}`))
        .join(',')
    }
    input.onchange = () => {
      const file = input.files?.[0]
      if (file) {
        resolve(URL.createObjectURL(file))
      } else {
        resolve(null)
      }
    }
    input.click()
  })
}

export function supportsTrafficLights(): boolean {
  return isTauri()
}

export async function convertFileSrc(path: string): Promise<string> {
  if (isTauri()) {
    const core = await import('@tauri-apps/api/core')
    return core.convertFileSrc(path)
  }
  return path
}
