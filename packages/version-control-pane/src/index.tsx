import { useEffect, useRef, useLayoutEffect } from 'react'
import { usePane, type PaneComponentProps } from '@zem/pane'
import { GitBranch } from '@mynaui/icons-react'
import { useStore } from './store'
import { useGit, setAddonApi } from './hooks/use-git'
import { useGitHub } from './hooks/use-github'
import { useVCKeyboard } from './hooks/use-vc-keyboard'
import { vcSettingsSchema } from './settings-schema'
import { Tabs } from './components/tabs'
import { Toolbar } from './components/toolbar'
import { ChangesList } from './components/changes-list'
import { CommitPanel } from './components/commit-panel'
import { DiffView } from './components/diff-view'
import { StatusBar } from './components/status-bar'
import { GithubTab } from './components/github/github-tab'
import type { DiffInfo } from './types'
import { versionControlLaunchSchema } from './launch-schema'

// Self-inject CSS
// @ts-ignore
import styles from './styles.css?inline'
if (typeof document !== 'undefined' && !document.querySelector('[data-pane-css="version-control"]')) {
  const s = document.createElement('style')
  s.textContent = styles
  s.setAttribute('data-pane-css', 'version-control')
  document.head.appendChild(s)
}

const paneRegistry = (window as any).__zemPaneRegistry

// Export setAddonApi for the app to inject the API
export { setAddonApi }

export function VersionControlPane({ paneId, isFocused }: PaneComponentProps) {
  const {
    status,
    loading,
    error,
    selectedFile,
    visualSelection,
    commitMessage,
    showDiff,
    diffContent,
    activeTab,
    branches,
    stashes,
    setActiveTab,
    setSelectedFile,
    setCommitMessage,
    setShowDiff,
    setDiffContent,
  } = useStore()

  const git = useGit()
  const github = useGitHub()
  const indicatorRef = useRef<HTMLDivElement>(null)
  const changesContainerRef = useRef<HTMLDivElement>(null)
  const refreshingRef = useRef(false)

  // Set the pane ID so the addon knows which pane to use
  useEffect(() => {
    git.setPaneId(paneId)
    github.setPaneId(paneId)
  }, [paneId])

  // Guard against overlapping refresh cycles. On page load the initial
  // useEffect and a WebSocket addon_action_updated event can fire back-to-back,
  // spawning concurrent fetchStatus/fetchBranches/fetchStashes calls. When the
  // first fetchStatus completes it sets loading=false while the second is still
  // in flight, which can briefly show stale or empty data.
  const refreshGit = () => {
    if (refreshingRef.current) return
    refreshingRef.current = true
    Promise.all([
      git.fetchStatus(),
      git.fetchBranches(),
      git.fetchStashes(),
    ]).finally(() => {
      refreshingRef.current = false
    })
  }

  const { rootRef } = usePane(
    paneId,
    isFocused,
    () => { /* focus handling */ },
    (action, path) => {
      if (action === 'refresh') {
        refreshGit()
      } else if (action === 'stage' && path) {
        git.stageFile(path)
      } else if (action === 'unstage' && path) {
        git.unstageFile(path)
      } else if (action === 'discard' && path) {
        git.discardFile(path)
      } else if (action === 'commit') {
        handleCommit()
      }
    }
  )

  const handleCommit = async () => {
    const success = await git.commit(commitMessage)
    if (success) {
      setCommitMessage('')
    }
  }

  const handleShowDiff = async (filePath: string, staged = false) => {
    const file = (status?.files ?? []).find((f) => f.path === filePath)
    if (file?.status === 'conflict') {
      const conflict = await git.fetchConflictFile(filePath)
      if (conflict) {
        setDiffContent({
          filePath,
          lines: [],
          isConflict: true,
          conflictContent: conflict.content,
        } as DiffInfo)
        setShowDiff(true)
      }
      return
    }
    const diff = await git.fetchDiff(filePath, staged)
    if (diff) {
      setDiffContent(diff as DiffInfo)
      setShowDiff(true)
    }
  }

  // ── Selection indicator bar ─────────────────────────────────────────────
  useLayoutEffect(() => {
    const el = indicatorRef.current
    if (!el) return
    if (!selectedFile) { el.style.display = 'none'; return }
    const container = changesContainerRef.current
    if (!container || !container.isConnected) { el.style.display = 'none'; return }
    const escaped = selectedFile.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    const row = container.querySelector<HTMLElement>(`[data-path="${escaped}"]`)
    if (!row) { el.style.display = 'none'; return }
    el.style.display = 'block'
    el.style.top = `${row.offsetTop}px`
    el.style.height = `${row.offsetHeight}px`
    row.scrollIntoView({ block: 'nearest' })
  }, [selectedFile, status])

  // ── Vim-style keyboard navigation ────────────────────────────────────────
  useVCKeyboard({
    paneId,
    isFocused,
    onStage: git.stageFile,
    onUnstage: git.unstageFile,
    onDiscard: git.discardFile,
    onShowDiff: handleShowDiff,
    onSwitchTab: (tab) => setActiveTab(tab),
  })

  // Initial load
  useEffect(() => {
    refreshGit()

    // Refresh when the addon's git watcher detects actual changes. The watcher
    // updates the git actions (git_branch/git_changes/git_remote_status) which
    // broadcasts an `addon_action_updated` event. No polling needed.
    const handler = (e: Event) => {
      const payload = (e as CustomEvent).detail
      if (payload?.addon_id === 'com.zem.version-control') {
        refreshGit()
        // Push/fetch can change PR state; keep GitHub data fresh when connected.
        if (useStore.getState().githubStatus?.configured) {
          github.fetchStatus()
        }
      }
    }
    window.addEventListener('addon_action_updated', handler)

    return () => {
      window.removeEventListener('addon_action_updated', handler)
      git.stopPolling()
    }
  }, [])

  const files = status?.files || []
  const stagedFiles = files.filter((f) => f.staged)
  const unstagedFiles = files.filter((f) => !f.staged && f.status !== 'untracked' && f.status !== 'deleted')
  const untrackedFiles = files.filter((f) => f.status === 'untracked')
  const deletedFiles = files.filter((f) => !f.staged && f.status === 'deleted')
  const totalChanges = stagedFiles.length + unstagedFiles.length + untrackedFiles.length + deletedFiles.length

  return (
    <div ref={rootRef} className="w-full h-full flex flex-col text-xs min-h-0">
      <div className='flex justify-between'>
        <Tabs
          active={activeTab}
          gitCount={totalChanges}
          onChange={setActiveTab}
        />

        {status && (
          <Toolbar
            branch={status.branch}
            loading={loading}
            ahead={status.ahead}
            behind={status.behind}
            branches={branches}
            stashes={stashes}
            onRefresh={refreshGit}
            onPush={git.push}
            onPull={git.pull}
            onFetch={git.fetch}
            onStash={() => git.createStash()}
            onCheckoutBranch={git.checkoutBranch}
            onStageAll={git.stageAll}
            onUnstageAll={git.unstageAll}
            onPopStash={git.popStash}
            onDropStash={git.dropStash}
          />
        )}
      </div>

      {activeTab === 'github' ? (
        <GithubTab currentBranch={status?.branch || ''} />
      ) : (
        <>
          <div ref={changesContainerRef} className="flex-1 overflow-y-auto vcs-scroll min-h-0 relative">
            <div
              ref={indicatorRef}
              className="absolute left-0 rounded-r-sm pointer-events-none z-10"
              style={{ display: 'none', backgroundColor: 'var(--primary)', width: 3 }}
            />
            {loading && !status ? (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                Loading repository status...
              </div>
            ) : error ? (
              <div className="p-4 text-red-400 text-xs">{error}</div>
            ) : !status ? (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                Not a git repository
              </div>
            ) : (
              <div>

                <CommitPanel
                  message={commitMessage}
                  onChange={setCommitMessage}
                  onCommit={handleCommit}
                  loading={loading}
                  disabled={totalChanges === 0}
                />

                <ChangesList
                  status={status}
                  selectedFile={selectedFile}
                  visualSelection={visualSelection}
                  onSelect={setSelectedFile}
                  onStage={git.stageFile}
                  onUnstage={git.unstageFile}
                  onDiscard={git.discardFile}
                  onShowDiff={handleShowDiff}
                />
              </div>
            )}
          </div>

          {showDiff && diffContent && (
            <DiffView
              diff={diffContent}
              file={selectedFile ? (status?.files ?? []).find(f => f.path === selectedFile) ?? null : null}
              onClose={() => {
                setShowDiff(false)
                setDiffContent(null)
              }}
              onStage={git.stageFile}
              onUnstage={git.unstageFile}
              onDiscard={git.discardFile}
              getFileContents={git.getFileContents}
              onResolveConflict={git.resolveConflictFile}
            />
          )}


          {status && (
            <StatusBar
              stagedCount={stagedFiles.length}
              unstagedCount={unstagedFiles.length}
              untrackedCount={untrackedFiles.length}
              deletedCount={deletedFiles.length}
              loading={loading}
            />
          )}
        </>
      )}
    </div>
  )
}

export function register(): void {
  paneRegistry.register({
    kind: 'version-control',
    title: 'Version Control',
    icon: ({ className }: { className?: string }) => (
      <GitBranch className={className} />
    ),
    component: VersionControlPane,
    settingsSchema: vcSettingsSchema,
    launchSchema: versionControlLaunchSchema,
    contextMenuActions: (paneId: number, targetPath?: string) => {
      return [
        {
          label: 'Refresh',
          shortcut: 'r',
          action: () => {
            window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'refresh' } }))
          }
        },
        ...(targetPath ? [
          {
            label: 'Stage',
            shortcut: 's',
            action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'stage', path: targetPath } }))
            }
          },
          {
            label: 'Discard',
            shortcut: 'd',
            danger: true,
            action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'discard', path: targetPath } }))
            }
          }
        ] : [])
      ]
    },
    registerBindings() {
      return [
        {
          keys: [{ key: 'g', meta: true, shift: true }],
          description: 'Open Version Control pane',
          action: () => {
            window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: 'version-control' } }))
          },
        },
      ]
    },
  })
}

export function unregister(): void {
  paneRegistry.unregister('version-control')
}

export const registerVersionControlPane = register
