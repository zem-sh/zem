import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  CheckIcon,
  ChevronRightIcon,
  ClipboardIcon,
  Edit03Icon,
  RefreshIcon,
} from '@hugeicons/core-free-icons'
import {
  Button,
  Checkbox,
  DialogFooter,
  Field,
  FieldLabel,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@zem-sh/ui'
import { LoadingIndicator } from '@/components/loading-indicator'
import { AddonPathInput } from '@/components/dialog/addon-path-input'
import {
  ERR_ADDON_BASE,
  ERR_ADDON_INVALID_PAYLOAD,
  canInvokeAddonOperation,
  mutationApi,
  queryApi,
  resolveAddonOperationTarget,
  type AddonError,
  type AddonOperationParam,
} from '@/lib/api'
import {
  LARGE_RESULT_PREVIEW_LIMIT,
  formatAddonOperationResult,
  getResultActions,
  getSessionResultAction,
  isAddonOperationResultEmpty,
  type AddonResultAction,
} from '@/lib/addon-operation-result'
import { invalidateQueries } from '@/lib/queries'
import type { AddonOperationDialogRequest } from '@/store/addon-operation-dialog-store'
import type { AddonOperationDef } from '@/store/addon-cache'
import { getActivePanes, useLayoutStore } from '@/store/layout-store'

type Phase = 'idle' | 'running' | 'result' | 'error'

type FormValue = string | boolean

/** Initial form state from a parameter schema's declared defaults. */
function initialFormValues(params: AddonOperationParam[]): Record<string, FormValue> {
  const values: Record<string, FormValue> = {}
  for (const param of params) {
    if (param.type === 'boolean') {
      values[param.name] = param.default === 'true'
      continue
    }
    if (param.type === 'select') {
      const choices = param.choices.map(choice => choice.value)
      values[param.name] =
        param.default && choices.includes(param.default)
          ? param.default
          : choices[0] ?? ''
      continue
    }
    values[param.name] = param.default
  }
  return values
}

/** Validate and convert form values into the operation's JSON payload. */
function buildParamsFromForm(
  params: AddonOperationParam[],
  values: Record<string, FormValue>,
): { params?: Record<string, unknown>; error?: string } {
  const payload: Record<string, unknown> = {}
  for (const param of params) {
    const label = param.title || param.name
    const raw = values[param.name]

    if (param.type === 'boolean') {
      const checked = raw === true
      if (param.required && !checked) return { error: `${label} is required` }
      payload[param.name] = checked
      continue
    }

    const text = typeof raw === 'string' ? raw : ''
    if (param.type === 'number' || param.type === 'integer') {
      const trimmed = text.trim()
      if (trimmed === '') {
        if (param.required) return { error: `${label} is required` }
        continue
      }
      const parsed = Number(trimmed)
      if (!Number.isFinite(parsed)) return { error: `${label} must be a number` }
      if (param.type === 'integer' && !Number.isInteger(parsed)) {
        return { error: `${label} must be a whole number` }
      }
      payload[param.name] = parsed
      continue
    }

    if (param.type === 'select') {
      const allowed = param.choices.some(choice => choice.value === text)
      if (!allowed) {
        if (param.required) return { error: `${label} is required` }
        continue
      }
      payload[param.name] = text
      continue
    }

    if (text.trim() === '') {
      if (param.required) return { error: `${label} is required` }
      continue
    }
    payload[param.name] = text
  }
  return { params: payload }
}

function OperationParamField({
  param,
  value,
  onChange,
  autoFocus,
}: {
  param: AddonOperationParam
  value: FormValue | undefined
  onChange: (value: FormValue) => void
  autoFocus?: boolean
}) {
  const id = `addon-operation-param-${param.name}`
  const label = param.title || param.name
  const description = param.description ? (
    <p className="px-2 text-[11px] leading-snug text-muted-foreground">{param.description}</p>
  ) : null

  if (param.type === 'boolean') {
    return (
      <Field orientation="vertical">
        <label
          htmlFor={id}
          className="flex w-fit items-center gap-2 px-2 text-xs font-medium"
        >
          <Checkbox
            id={id}
            checked={value === true}
            onCheckedChange={checked => onChange(checked === true)}
          />
          {label}
          {param.required && <span className="text-destructive">*</span>}
        </label>
        {description}
      </Field>
    )
  }

  if (param.type === 'select') {
    const current = typeof value === 'string' ? value : ''
    return (
      <Field orientation="vertical">
        <FieldLabel htmlFor={id}>
          {label}
          {param.required && <span className="text-destructive">*</span>}
        </FieldLabel>
        <Select
          value={current}
          onValueChange={next => onChange(typeof next === 'string' ? next : '')}
        >
          <SelectTrigger id={id} className="w-full" autoFocus={autoFocus}>
            <SelectValue placeholder={param.placeholder || `Choose ${label}`} />
          </SelectTrigger>
          <SelectContent>
            {param.choices.map(choice => (
              <SelectItem key={choice.value} value={choice.value}>
                {choice.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {description}
      </Field>
    )
  }

  const text = typeof value === 'string' ? value : ''
  return (
    <Field orientation="vertical">
      <FieldLabel htmlFor={id}>
        {label}
        {param.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      {param.type === 'textarea' ? (
        <Textarea
          id={id}
          value={text}
          onChange={event => onChange(event.target.value)}
          placeholder={param.placeholder || undefined}
          spellCheck={false}
          className="min-h-24 text-xs"
        />
      ) : param.type === 'path' ? (
        <AddonPathInput
          id={id}
          value={text}
          onChange={next => onChange(next)}
          placeholder={param.placeholder || undefined}
        />
      ) : (
        <Input
          id={id}
          autoFocus={autoFocus}
          type={param.type === 'number' || param.type === 'integer' ? 'number' : 'text'}
          step={param.type === 'integer' ? 1 : param.type === 'number' ? 'any' : undefined}
          value={text}
          onChange={event => onChange(event.target.value)}
          placeholder={param.placeholder || undefined}
          spellCheck={false}
        />
      )}
      {description}
    </Field>
  )
}

function operationKey(operation: AddonOperationDef): string {
  return `${operation.addonId}:${operation.scope}:${operation.name}:${operation.kind}`
}

function operationTitle(operation: AddonOperationDef): string {
  return (operation.title || operation.name).replace(/_/g, ' ')
}

function scopeLabel(operation: AddonOperationDef): string {
  if (operation.scope === 'server') return 'Server'
  if (operation.scope === 'session') return 'Session'
  return 'Pane'
}

async function copyText(text: string): Promise<void> {
  const bridge = (window as unknown as {
    __zemCopyText?: (value: string) => Promise<void>
  }).__zemCopyText
  if (bridge) {
    await bridge(text)
    return
  }
  await navigator.clipboard.writeText(text)
}

function asAddonError(error: unknown): AddonError {
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>
    if (typeof record.message === 'string') {
      return {
        code: typeof record.code === 'number' ? record.code : ERR_ADDON_BASE,
        message: record.message,
      }
    }
  }
  return {
    code: ERR_ADDON_BASE,
    message: error instanceof Error ? error.message : String(error),
  }
}

/** Whether an opening auto-runs immediately (its inputs are known upfront). */
function initialPhaseFor(request: AddonOperationDialogRequest): Phase {
  const operation = request.operation
  if (!operation || request.mode !== 'run') return 'idle'
  const params = operation.params
  if (params.length === 0) return 'running'
  const built = buildParamsFromForm(params, initialFormValues(params))
  return built.error ? 'idle' : 'running'
}

/**
 * Rendered as the second view of the command palette popup: the palette list
 * slides out and this replaces it in place. Mounted fresh per request
 * (`key={request.id}` upstream) so the first paint already shows the target
 * operation and phase instead of flashing the previous request's state.
 */
export function AddonOperationView({
  request,
  onBack,
  onClose,
}: {
  request: AddonOperationDialogRequest
  /** Step back to the command palette list. */
  onBack: () => void
  /** Dismiss the whole palette (completed mutations, result actions). */
  onClose: () => void
}) {
  const initialParams = request.operation?.params ?? []
  const [selected, setSelected] = useState<AddonOperationDef | null>(request.operation)
  const [paramsText, setParamsText] = useState(request.params)
  const [formValues, setFormValues] = useState<Record<string, FormValue>>(() =>
    initialFormValues(initialParams),
  )
  const [usingJson, setUsingJson] = useState(initialParams.length === 0)
  const [formError, setFormError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>(() => initialPhaseFor(request))
  const [result, setResult] = useState<unknown>(undefined)
  const [error, setError] = useState<AddonError | null>(null)
  const [showFullOutput, setShowFullOutput] = useState(false)
  const [copied, setCopied] = useState(false)
  const [actionPending, setActionPending] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const runSequence = useRef(0)
  const viewRef = useRef<HTMLDivElement>(null)
  const resultListRef = useRef<HTMLDivElement>(null)

  const execute = useCallback(
    async (
      operation: AddonOperationDef,
      rawParams: string,
      currentRequest: AddonOperationDialogRequest,
    ) => {
      const runId = ++runSequence.current
      setSelected(operation)
      setParamsText(rawParams)
      setPhase('running')
      setResult(undefined)
      setError(null)
      setShowFullOutput(false)
      setCopied(false)
      setActionError(null)
      setActionPending(null)

      const requestParams = rawParams.trim() === '' ? '{}' : rawParams
      try {
        JSON.parse(requestParams)
      } catch (parseError) {
        if (runId !== runSequence.current) return
        setPhase('error')
        setError({
          code: ERR_ADDON_INVALID_PAYLOAD,
          message: `Invalid JSON parameters: ${
            parseError instanceof Error ? parseError.message : String(parseError)
          }`,
        })
        return
      }

      try {
        const state = useLayoutStore.getState()
        const session = state.sessions[state.focusedWs]
        const activePane = session
          ? getActivePanes(session).find(pane => pane.id === state.focusedPaneId)
          : undefined
        const paneId =
          currentRequest.paneId ??
          (operation.scope === 'pane' && activePane?.kind === operation.pane
            ? activePane.id
            : null)
        const target = resolveAddonOperationTarget(
          {
            scope: operation.scope,
            pane: operation.pane,
            requiresInstance: operation.requiresInstance,
          },
          {
            sessionId: currentRequest.sessionId,
            pane: paneId != null ? { id: paneId } : null,
          },
        )
        const runner = operation.kind === 'query' ? queryApi : mutationApi
        const response = await runner.run(operation.name, {
          addon: operation.addonId,
          target,
          params: requestParams,
          role: currentRequest.role,
        })
        if (runId !== runSequence.current) return
        if (!response.success) {
          setPhase('error')
          setError(
            response.error ?? {
              code: ERR_ADDON_BASE,
              message: 'Add-on operation failed',
            },
          )
          return
        }
        setResult(response.data)
        setPhase('result')
      } catch (runError) {
        if (runId !== runSequence.current) return
        setPhase('error')
        setError(asAddonError(runError))
      }
    },
    [],
  )

  useEffect(() => {
    const operation = request.operation
    if (!operation || request.mode !== 'run') return
    const params = operation.params
    // Declared params auto-run only when every required input can be
    // satisfied from defaults; otherwise open the form for the user.
    if (params.length > 0) {
      const built = buildParamsFromForm(params, initialFormValues(params))
      if (built.error) return
      void execute(operation, JSON.stringify(built.params ?? {}), request)
      return
    }
    void execute(operation, request.params, request)
    // The content is keyed by request id, so this runs once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selectedKey = selected ? operationKey(selected) : ''
  const formattedResult = useMemo(
    () => (phase === 'result' ? formatAddonOperationResult(result) : ''),
    [phase, result],
  )
  const resultEmpty = phase === 'result' && isAddonOperationResultEmpty(result)
  const resultLarge = formattedResult.length > LARGE_RESULT_PREVIEW_LIMIT
  const displayedResult =
    resultLarge && !showFullOutput
      ? `${formattedResult.slice(0, LARGE_RESULT_PREVIEW_LIMIT)}\n…`
      : formattedResult
  const sessionAction = phase === 'result' ? getSessionResultAction(result) : null
  const resultActions = phase === 'result' ? getResultActions(result) : []
  const mutationBlocked = selected
    ? !canInvokeAddonOperation(selected.kind, request.role)
    : false

  // Focus the first input when a form opens (and again after "Edit
  // parameters"), so the whole flow can be driven from the keyboard. Wait two
  // frames: the dialog's focus guard returns focus to the popup after the
  // clicked control unmounts, which would otherwise steal the first frame.
  useEffect(() => {
    if (phase !== 'idle' || !selected) return
    let cancelled = false
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (cancelled) return
        if (selected.params.length > 0 && !usingJson) {
          const first = selected.params[0]
          document.getElementById(`addon-operation-param-${first.name}`)?.focus()
        } else {
          document.getElementById('addon-operation-params')?.focus()
        }
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
    }
    // Only re-focus when the operation/form mode changes, not per keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, phase, usingJson])

  // Land focus on the first clickable result action (e.g. a worktree row) so
  // Enter immediately runs it and Arrow Up/Down moves through the list.
  useEffect(() => {
    if (phase !== 'result' || resultActions.length === 0) return
    const frame = requestAnimationFrame(() => {
      resultListRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, resultActions.length])

  // The palette input unmounts with the list view, so keep keyboard ownership
  // inside this view even when there is no field or result row to focus.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const view = viewRef.current
      if (!view || view.contains(document.activeElement)) return
      view.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  const handleBack = useCallback(() => {
    runSequence.current++
    onBack()
  }, [onBack])

  const handleRun = useCallback(() => {
    if (!selected || !request || mutationBlocked) return
    if (selected.params.length > 0 && !usingJson) {
      const built = buildParamsFromForm(selected.params, formValues)
      if (built.error) {
        setFormError(built.error)
        return
      }
      setFormError(null)
      void execute(selected, JSON.stringify(built.params ?? {}), request)
      return
    }
    setFormError(null)
    void execute(selected, paramsText, request)
  }, [selected, request, mutationBlocked, usingJson, formValues, paramsText, execute])

  // Read commands have no footer while running/after the result: the body
  // keeps the same height across the spinner -> result swap (no jump) and
  // they step back with the header button, Esc/outside click, or by picking
  // a result row.
  const showFooter =
    (phase === 'idle' && selected != null) ||
    phase === 'error' ||
    (phase === 'result' &&
      selected != null &&
      (selected.kind === 'mutation' || selected.params.length > 0))

  const handleViewKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
      const target = event.target as HTMLElement | null
      if (!target) return
      // Buttons, links, and select/combobox controls own Enter themselves.
      if (target.closest('button, a, [role="combobox"], [role="listbox"], [role="option"]')) return
      if (target.tagName === 'TEXTAREA') {
        // Plain Enter inserts a newline in JSON; Cmd/Ctrl+Enter runs instead.
        if (!(event.metaKey || event.ctrlKey) || phase !== 'idle') return
        event.preventDefault()
        handleRun()
        return
      }
      if ((phase === 'idle' || phase === 'error') && selected) {
        event.preventDefault()
        handleRun()
      }
    },
    [phase, selected, handleRun],
  )

  const handleResultListKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const buttons = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
      )
      if (buttons.length === 0) return
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
      let next = current
      if (event.key === 'ArrowDown') next = current < 0 ? 0 : Math.min(current + 1, buttons.length - 1)
      else if (event.key === 'ArrowUp') next = current < 0 ? buttons.length - 1 : Math.max(current - 1, 0)
      else if (event.key === 'Home') next = 0
      else next = buttons.length - 1
      event.preventDefault()
      buttons[next]?.focus()
    },
    [],
  )

  const handleEditParams = useCallback(() => {
    setPhase('idle')
    setError(null)
    setResult(undefined)
  }, [])

  const handleUseJson = useCallback(() => {
    if (!selected) return
    if (selected.params.length > 0) {
      const built = buildParamsFromForm(selected.params, formValues)
      if (!built.error) {
        setParamsText(JSON.stringify(built.params ?? {}, null, 2))
      }
    }
    setFormError(null)
    setUsingJson(true)
  }, [selected, formValues])

  const handleUseForm = useCallback(() => {
    if (!selected) return
    if (selected.params.length > 0) {
      try {
        const parsed: unknown = JSON.parse(paramsText.trim() === '' ? '{}' : paramsText)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const record = parsed as Record<string, unknown>
          const next = initialFormValues(selected.params)
          for (const param of selected.params) {
            const value = record[param.name]
            if (value === undefined || value === null) continue
            if (param.type === 'boolean') {
              next[param.name] = value === true || value === 'true'
            } else {
              next[param.name] = String(value)
            }
          }
          setFormValues(next)
        }
      } catch {
        // Invalid JSON: keep the current form values.
      }
    }
    setFormError(null)
    setUsingJson(false)
  }, [selected, paramsText])

  const handleCopy = useCallback(async () => {
    if (!formattedResult) return
    try {
      await copyText(formattedResult)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }, [formattedResult])

  const handleResultAction = useCallback(
    async (action: AddonResultAction, index: number) => {
      if (!selected || !request) return
      const kind = action.kind ?? 'mutation'
      if (!canInvokeAddonOperation(kind, request.role)) {
        setActionError('Read-only accounts cannot run add-on mutations.')
        return
      }
      setActionError(null)
      setActionPending(index)
      try {
        const state = useLayoutStore.getState()
        const session = state.sessions[state.focusedWs]
        const activePane = session
          ? getActivePanes(session).find(pane => pane.id === state.focusedPaneId)
          : undefined
        const paneId =
          request.paneId ??
          (selected.scope === 'pane' && activePane?.kind === selected.pane
            ? activePane.id
            : null)
        const target = resolveAddonOperationTarget(
          {
            scope: selected.scope,
            pane: selected.pane,
            requiresInstance: selected.requiresInstance,
          },
          {
            sessionId: request.sessionId,
            pane: paneId != null ? { id: paneId } : null,
          },
        )
        const runner = kind === 'query' ? queryApi : mutationApi
        const response = await runner.run(action.operation, {
          addon: selected.addonId,
          target,
          params: action.params ?? {},
          role: request.role,
        })
        if (!response.success) {
          setActionError(response.error?.message || 'Add-on operation failed')
          return
        }
        invalidateQueries({ queryKey: ['tabs'] })
        invalidateQueries({ queryKey: ['sessions'] })
        onClose()
      } catch (runError) {
        setActionError(runError instanceof Error ? runError.message : String(runError))
      } finally {
        setActionPending(null)
      }
    },
    [selected, request, onClose],
  )

  const handleOpenSession = useCallback(() => {
    if (!sessionAction) return
    invalidateQueries({ queryKey: ['sessions'] })
    useLayoutStore.getState().focusSessionById(sessionAction.sessionId)
    onClose()
  }, [sessionAction, onClose])

  const sortedOperations = useMemo(
    () =>
      [...(request?.operations ?? [])].sort((left, right) => {
        const addon = left.addonName.localeCompare(right.addonName)
        return addon !== 0
          ? addon
          : operationTitle(left).localeCompare(operationTitle(right))
      }),
    [request?.operations],
  )

  return (
    <div
      ref={viewRef}
      tabIndex={-1}
      className="flex h-full min-h-0 flex-col gap-2.5 p-2 outline-none"
      onKeyDown={handleViewKeyDown}
    >
      <div className="flex shrink-0 flex-col gap-1 px-2">
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            className="-ml-2"
            onClick={handleBack}
            title="Back to commands (Esc)"
          >
            <Icon icon={ArrowLeft01Icon} size="md" className="mr-1" />
            Back
          </Button>
          {selected && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              <span className="rounded-md bg-foreground/5 px-1.5 py-0.5 text-[10px] leading-none font-medium text-muted-foreground ring-1 ring-border/60 ring-inset">
                {selected.addonName}
              </span>
              <span className="rounded-md bg-foreground/5 px-1.5 py-0.5 text-[10px] leading-none font-medium text-muted-foreground ring-1 ring-border/60 ring-inset">
                {selected.kind === 'mutation' ? 'Write' : 'Read'}
              </span>
            </div>
          )}
        </div>
        <div className="min-w-0">
          <h2 className="w-auto text-sm leading-5 font-medium text-foreground select-none">
            {selected ? operationTitle(selected) : 'Run add-on command'}
          </h2>
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
            {selected
              ? selected.description
              : 'Choose a server or session command from the installed add-ons.'}
          </p>
        </div>
      </div>

      <div className="min-h-0 shrink overflow-y-auto">
        {!selected ? (
          <Select
            value={selectedKey}
            onValueChange={value => {
              const operation = sortedOperations.find(op => operationKey(op) === value)
              if (!operation) return
              setSelected(operation)
              setParamsText('{}')
              setFormValues(initialFormValues(operation.params))
              setUsingJson(operation.params.length === 0)
              setFormError(null)
              setPhase('idle')
              setResult(undefined)
              setError(null)
              setActionError(null)
            }}
          >
            <SelectTrigger className="w-full" autoFocus>
              <SelectValue placeholder="Choose an add-on command" />
            </SelectTrigger>
            <SelectContent>
              {sortedOperations.map(operation => (
                <SelectItem key={operationKey(operation)} value={operationKey(operation)}>
                  {operation.addonName} · {operationTitle(operation)} ({scopeLabel(operation)} · {operation.kind})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        {selected && phase === 'idle' && (
          selected.params.length > 0 && !usingJson ? (
            <div className="space-y-3">
              {selected.params.map((param, index) => (
                <OperationParamField
                  key={param.name}
                  param={param}
                  value={formValues[param.name]}
                  autoFocus={index === 0}
                  onChange={value => {
                    setFormError(null)
                    setFormValues(current => ({ ...current, [param.name]: value }))
                  }}
                />
              ))}
              {formError && (
                <p className="flex items-center gap-1.5 px-2 text-xs text-destructive" role="alert">
                  <Icon icon={AlertCircleIcon} size="sm" />
                  {formError}
                </p>
              )}
              {mutationBlocked && (
                <p className="flex items-center gap-1.5 px-2 text-xs text-destructive" role="alert">
                  <Icon icon={AlertCircleIcon} size="sm" />
                  Read-only accounts cannot run add-on mutations.
                </p>
              )}
            </div>
          ) : (
            <Field orientation="vertical">
              <div className="flex items-center justify-between px-2">
                <FieldLabel htmlFor="addon-operation-params" className="px-0">
                  Parameters (JSON)
                </FieldLabel>
                <span className="text-[10px] text-muted-foreground">⌘↵ to run</span>
              </div>
              <Textarea
                id="addon-operation-params"
                value={paramsText}
                onChange={event => setParamsText(event.target.value)}
                spellCheck={false}
                className="min-h-40 font-mono text-xs"
                placeholder="{}"
              />
              {formError && (
                <p className="flex items-center gap-1.5 px-2 text-xs text-destructive" role="alert">
                  <Icon icon={AlertCircleIcon} size="sm" />
                  {formError}
                </p>
              )}
              {mutationBlocked && (
                <p className="flex items-center gap-1.5 px-2 text-xs text-destructive" role="alert">
                  <Icon icon={AlertCircleIcon} size="sm" />
                  Read-only accounts cannot run add-on mutations.
                </p>
              )}
            </Field>
          )
        )}

        {phase === 'running' && (
          <div className="flex flex-col items-center justify-center gap-2 py-7 text-xs text-muted-foreground">
            <LoadingIndicator size="md" />
            <span>Running…</span>
          </div>
        )}

        {phase === 'error' && error && (
          <div className="space-y-2 rounded-lg bg-destructive/5 p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-destructive">
              <Icon icon={AlertCircleIcon} size="sm" />
              Command failed
              <span className="font-mono text-[10px] text-muted-foreground">code {error.code}</span>
            </p>
            <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-5">
              {error.message}
            </pre>
          </div>
        )}

        {phase === 'result' && resultActions.length > 0 && (
          <div className="space-y-1.5">
            <div
              ref={resultListRef}
              className="space-y-0.5"
              onKeyDown={handleResultListKeyDown}
            >
              {resultActions.map((action, index) => (
                <button
                  key={`${action.operation}-${index}`}
                  type="button"
                  onClick={() => void handleResultAction(action, index)}
                  disabled={actionPending != null}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm leading-5 font-medium">{action.label}</div>
                    {action.description && (
                      <div className="truncate font-mono text-[10px] text-muted-foreground">
                        {action.description}
                      </div>
                    )}
                  </div>
                  {actionPending === index ? (
                    <LoadingIndicator size="sm" />
                  ) : (
                    <Icon
                      icon={ChevronRightIcon}
                      size="md"
                      className="shrink-0 text-muted-foreground"
                    />
                  )}
                </button>
              ))}
            </div>
            {actionError && (
              <p className="flex items-center gap-1.5 px-2 text-xs text-destructive" role="alert">
                <Icon icon={AlertCircleIcon} size="sm" />
                {actionError}
              </p>
            )}
          </div>
        )}

        {phase === 'result' && resultActions.length === 0 && (
          <div className="space-y-2">
            {resultEmpty ? (
              <div className="flex items-center gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
                <Icon icon={CheckIcon} size="sm" />
                Completed with no output.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 px-2">
                  <span className="text-xs text-muted-foreground">
                    Result{formattedResult.length > 0 ? ` · ${formattedResult.length.toLocaleString()} chars` : ''}
                  </span>
                  <div className="flex items-center gap-1">
                    {resultLarge && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowFullOutput(current => !current)}
                      >
                        {showFullOutput ? 'Show preview' : 'Show full output'}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void handleCopy()}
                      aria-label="Copy result"
                      title={copied ? 'Copied' : 'Copy result'}
                    >
                      <Icon icon={copied ? CheckIcon : ClipboardIcon} size="md" />
                    </Button>
                  </div>
                </div>
                <pre className="max-h-[min(52vh,480px)] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted/60 p-2.5 font-mono text-xs leading-5">
                  {displayedResult}
                </pre>
              </>
            )}
            {sessionAction && (
              <Button type="button" variant="outline" onClick={handleOpenSession}>
                {sessionAction.name ? `Open session “${sessionAction.name}”` : `Open session #${sessionAction.sessionId}`}
              </Button>
            )}
          </div>
        )}
      </div>

      {showFooter && (
        <DialogFooter className="shrink-0">
          {phase === 'idle' && (
            <>
              {selected && selected.params.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  className="mr-auto"
                  onClick={usingJson ? handleUseForm : handleUseJson}
                >
                  {usingJson ? 'Use form' : 'Edit as JSON'}
                </Button>
              )}
              <Button
                type="button"
                className="w-24"
                onClick={handleRun}
                disabled={!selected || mutationBlocked}
              >
                Run
              </Button>
            </>
          )}
          {phase === 'error' && (
            <>
              {selected && selected.params.length > 0 && (
                <Button type="button" variant="outline" onClick={handleEditParams}>
                  <Icon icon={Edit03Icon} size="sm" />
                  Edit parameters
                </Button>
              )}
              <Button type="button" className="w-24" onClick={handleRun}>
                <Icon icon={RefreshIcon} size="sm" />
                Retry
              </Button>
            </>
          )}
          {phase === 'result' && (
            <>
              {selected && selected.params.length > 0 && (
                <Button type="button" variant="ghost" onClick={handleEditParams}>
                  <Icon icon={Edit03Icon} size="sm" />
                  Edit parameters
                </Button>
              )}
              {selected?.kind === 'mutation' && (
                <Button type="button" className="w-24" onClick={onClose}>Done</Button>
              )}
            </>
          )}
        </DialogFooter>
      )}
    </div>
  )
}
