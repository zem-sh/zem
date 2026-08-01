export interface AddonApi {
  runPaneCommand: (paneKind: string, command: string, params?: string, paneId?: number) => Promise<unknown>
}

let addonApi: AddonApi = { runPaneCommand: async () => null }

export function setAddonApi(api: AddonApi) {
  addonApi = api
}

export function getAddonApi(): AddonApi {
  return addonApi
}
