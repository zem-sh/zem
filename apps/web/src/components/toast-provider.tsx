"use client"

import { createContext, useContext, useEffect, type ReactNode } from "react"
import {
  useAnimatedToastStack,
  AnimatedToastStack,
  type ToastInput,
} from "@/components/motion/animated-toast-stack"

interface ToastContextValue {
  showToast: (input: ToastInput) => string
  dismissToast: (id: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider")
  }
  return context
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { toasts, showToast, dismissToast } = useAnimatedToastStack({
    defaultDuration: 4000,
  })

  // Listen for custom toast events dispatched from the WebSocket event watcher
  useEffect(() => {
    function handleShowToast(e: CustomEvent<ToastInput>) {
      showToast(e.detail)
    }
    window.addEventListener('show-toast', handleShowToast as EventListener)
    return () => window.removeEventListener('show-toast', handleShowToast as EventListener)
  }, [showToast])

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <AnimatedToastStack
        toasts={toasts}
        onDismiss={dismissToast}
        position="top-center"
        fixed
      />
    </ToastContext.Provider>
  )
}
