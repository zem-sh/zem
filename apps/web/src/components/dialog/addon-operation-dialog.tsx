import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircleIcon,
  CheckIcon,
  ClipboardIcon,
  Edit03Icon,
  PlayIcon,
  RefreshIcon,
} from '@hugeicons/core-free-icons'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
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
  getSessionResultAction,
  isAddonOperationResultEmpty,
} from '@/lib/addon-operation-result'
import { invalidateQueries } from '@/lib/queries'
import { useAddonOperationDialogStore, type AddonOperationDialogRequest } from '@/store/addon-operation-dialog-store'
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
}: {
  param: AddonOperationParam
  value: FormValue | undefined
  onChange: (value: FormValue) => void
}) {
  const id = `addon-operation-param-${param.name}`
  const label = param.title || param.name

  if (param.type === 'boolean') {
    return (
      <div className="space-y-1">
        <label htmlFor={id} className="flex items-center gap-2 text-xs font-medium">
          <Checkbox
            id={id}
            checked={value === true}
            onCheckedChange={checked => onChange(checked === true)}
          />
          {label}
          {param.required && <span className="text-destructive">*</span>}
        </label>
        {param.description && (
          <p className="ps-6 text-[11px] text-muted-foreground">{param.description}</p>
        )}
      </div>
    )
  }

  if (param.type === 'select') {
    const current = typeof value === 'string' ? value : ''
    return (
      <div className="space-y-1">
        <label htmlFor={id} className="text-xs font-medium">
          {label}
          {param.required && <span className="text-destructive"> *</span>}
        </label>
        <Select
          value={current}
          onValueChange={next => onChange(typeof next === 'string' ? next : '')}
        >
          <SelectTrigger id={id} className="w-full">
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
        {param.description && (
          <p className="text-[11px] text-muted-foreground">{param.description}</p>
        )}
      </div>
    )
  }

  const text = typeof value === 'string' ? value : ''
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
        {param.required && <span className="text-destructive"> *</span>}
      </label>
      {param.type === 'textarea' ? (
        <Textarea
          id={id}
          value={text}
          onChange={event => onChange(event.target.value)}
          placeholder={param.placeholder || undefined}
          spellCheck={false}
          className="min-h-24 font-mono text-xs"
        />
      ) : (
        <Input
          id={id}
          type={param.type === 'number' || param.type === 'integer' ? 'number' : 'text'}
          step={param.type === 'integer' ? 1 : param.type === 'number' ? 'any' : undefined}
          value={text}
          onChange={event => onChange(event.target.value)}
          placeholder={param.placeholder || undefined}
          spellCheck={false}
          className="font-mono text-xs"
        />
      )}
      {param.description && (
        <p className="text-[11px] text-muted-foreground">{param.description}</p>
      )}
    </div>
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

function targetLabel(
  operation: AddonOperationDef,
  request: AddonOperationDialogRequest,
): string {
  if (operation.scope === 'server') return 'Server'
  if (operation.scope === 'session') {
    return request.sessionId ? `Session #${request.sessionId}` : 'Session (none selected)'
  }
  return operation.pane ? `Pane ${operation.pane}` : 'Pane'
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

export function AddonOperationDialog() {
  const request = useAddonOperationDialogStore(s => s.request)
  const closeOperation = useAddonOperationDialogStore(s => s.closeOperation)
  const [selected, setSelected] = useState<AddonOperationDef | null>(null)
  const [paramsText, setParamsText] = useState('{}')
  const [formValues, setFormValues] = useState<Record<string, FormValue>>({})
  const [usingJson, setUsingJson] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [result, setResult] = useState<unknown>(undefined)
  const [error, setError] = useState<AddonError | null>(null)
  const [showFullOutput, setShowFullOutput] = useState(false)
  const [copied, setCopied] = useState(false)
  const runSequence = useRef(0)
  const autoRunRequest = useRef<number | null>(null)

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
    if (!request) return
    const params = request.operation?.params ?? []
    setSelected(request.operation)
    setParamsText(request.params)
    setFormValues(initialFormValues(params))
    setUsingJson(params.length === 0)
    setFormError(null)
    setPhase('idle')
    setResult(undefined)
    setError(null)
    setShowFullOutput(false)
    setCopied(false)
    if (
      request.operation &&
      request.mode === 'run' &&
      autoRunRequest.current !== request.id
    ) {
      autoRunRequest.current = request.id
      // Declared params auto-run only when every required input can be
      // satisfied from defaults; otherwise open the form for the user.
      if (params.length > 0) {
        const built = buildParamsFromForm(params, initialFormValues(params))
        if (built.error) return
        void execute(request.operation, JSON.stringify(built.params ?? {}), request)
        return
      }
      void execute(request.operation, request.params, request)
    }
  }, [request, execute])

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
  const mutationBlocked = selected
    ? !canInvokeAddonOperation(selected.kind, request?.role)
    : false

  const handleClose = useCallback(() => {
    runSequence.current++
    closeOperation()
  }, [closeOperation])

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

  const handleOpenSession = useCallback(() => {
    if (!sessionAction) return
    invalidateQueries({ queryKey: ['sessions'] })
    useLayoutStore.getState().focusSessionById(sessionAction.sessionId)
    closeOperation()
  }, [sessionAction, closeOperation])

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

  if (!request) return null

  const selectedKey = selected ? operationKey(selected) : ''
  return (
    <Dialog open onOpenChange={open => { if (!open) handleClose() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-2xl">
        <DialogTitle>
          {selected ? operationTitle(selected) : 'Run add-on command'}
        </DialogTitle>
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-2 pb-1">
          {!selected ? (
            <div className="space-y-2">
              <p className="text-[11px] text-muted-foreground">
                Choose a server or session command from the installed add-ons.
              </p>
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
                }}
              >
                <SelectTrigger className="w-full">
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
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              <span>{selected.addonName}</span>
              <span>·</span>
              <span>{scopeLabel(selected)}</span>
              <span>·</span>
              <span>{targetLabel(selected, request)}</span>
              <span className="rounded-md bg-foreground/5 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border/60 ring-inset">
                {selected.kind === 'mutation' ? 'Write' : 'Read'}
              </span>
              {selected.description && (
                <>
                  <span>·</span>
                  <span>{selected.description}</span>
                </>
              )}
            </div>
          )}

          {selected && phase === 'idle' && (
            selected.params.length > 0 && !usingJson ? (
              <div className="space-y-3">
                {selected.params.map(param => (
                  <OperationParamField
                    key={param.name}
                    param={param}
                    value={formValues[param.name]}
                    onChange={value => {
                      setFormError(null)
                      setFormValues(current => ({ ...current, [param.name]: value }))
                    }}
                  />
                ))}
                {formError && (
                  <p className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
                    <Icon icon={AlertCircleIcon} size="sm" />
                    {formError}
                  </p>
                )}
                {mutationBlocked && (
                  <p className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
                    <Icon icon={AlertCircleIcon} size="sm" />
                    Read-only accounts cannot run add-on mutations.
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleUseJson}
                  className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  Edit as JSON
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="addon-operation-params" className="text-xs font-medium">
                    Parameters (JSON)
                  </label>
                  {selected.params.length > 0 && (
                    <button
                      type="button"
                      onClick={handleUseForm}
                      className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    >
                      Use form
                    </button>
                  )}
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
                  <p className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
                    <Icon icon={AlertCircleIcon} size="sm" />
                    {formError}
                  </p>
                )}
                {mutationBlocked && (
                  <p className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
                    <Icon icon={AlertCircleIcon} size="sm" />
                    Read-only accounts cannot run add-on mutations.
                  </p>
                )}
              </div>
            )
          )}

          {phase === 'running' && (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <LoadingIndicator size="md" />
              <span>Running command…</span>
            </div>
          )}

          {phase === 'error' && error && (
            <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-destructive">
                <Icon icon={AlertCircleIcon} size="sm" />
                Command failed
                <span className="font-mono text-[10px] text-muted-foreground">code {error.code}</span>
              </p>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5">
                {error.message}
              </pre>
            </div>
          )}

          {phase === 'result' && (
            <div className="space-y-2">
              {resultEmpty ? (
                <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/50 p-4 text-xs text-muted-foreground">
                  <Icon icon={CheckIcon} size="sm" />
                  Completed with no output.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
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
                        variant="outline"
                        size="icon-sm"
                        onClick={() => void handleCopy()}
                        aria-label="Copy result"
                        title={copied ? 'Copied' : 'Copy result'}
                      >
                        <Icon icon={copied ? CheckIcon : ClipboardIcon} size="md" />
                      </Button>
                    </div>
                  </div>
                  <pre className="max-h-[min(52vh,480px)] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#0b0d10] p-3 font-mono text-[11px] leading-5 text-[#d4d4d8]">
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
        <DialogFooter>
          {phase === 'idle' && (
            <>
              <Button type="button" variant="ghost" onClick={handleClose}>Cancel</Button>
              <Button
                type="button"
                onClick={handleRun}
                disabled={!selected || mutationBlocked}
              >
                <Icon icon={PlayIcon} size="sm" />
                Run
              </Button>
            </>
          )}
          {phase === 'running' && (
            <Button type="button" variant="ghost" onClick={handleClose}>Close</Button>
          )}
          {phase === 'error' && (
            <>
              <Button type="button" variant="ghost" onClick={handleEditParams}>
                <Icon icon={Edit03Icon} size="sm" />
                Edit parameters
              </Button>
              <Button type="button" variant="outline" onClick={handleRun}>
                <Icon icon={RefreshIcon} size="sm" />
                Retry
              </Button>
              <Button type="button" onClick={handleClose}>Close</Button>
            </>
          )}
          {phase === 'result' && (
            <>
              <Button type="button" variant="ghost" onClick={handleEditParams}>
                <Icon icon={Edit03Icon} size="sm" />
                Edit parameters
              </Button>
              <Button type="button" onClick={handleClose}>Close</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
