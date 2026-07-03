import * as React from "react"

interface SlotProps {
  children?: React.ReactNode
  className?: string
  [key: `data-${string}`]: string | boolean | undefined
  [key: string]: unknown
}

const SlotRoot = React.forwardRef<HTMLElement, SlotProps>(
  (props, ref) => {
    const { children, ...rest } = props
    if (React.isValidElement(children)) {
      return React.cloneElement(children, {
        ...rest,
        ref,
      } as Record<string, unknown>)
    }
    return null
  }
)
SlotRoot.displayName = "SlotRoot"

export { SlotRoot as Slot }
