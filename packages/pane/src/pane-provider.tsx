import { createContext, useContext } from 'react'

interface PaneContextValue {
  focusPaneByUuid: (uuid: string) => void
}

const PaneContext = createContext<PaneContextValue>({
  focusPaneByUuid: () => {},
})

export function PaneProvider({
  focusPaneByUuid,
  children,
}: {
  focusPaneByUuid: (uuid: string) => void
  children: React.ReactNode
}) {
  return (
    <PaneContext.Provider value={{ focusPaneByUuid }}>
      {children}
    </PaneContext.Provider>
  )
}

export function usePaneContext(): PaneContextValue {
  return useContext(PaneContext)
}
