import { useState, useMemo, useRef, useEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

import { Search01Icon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { resolvePaneEmoji } from '@/lib/pane-icons'
import { nerdIconMap, nerdIconCategories } from '@/lib/nerd-icons'
import { devIconMap, devIconCategories } from '@/lib/dev-icons'
import {
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@zem-sh/ui'

const EMOJI_CATEGORIES: Record<string, string[]> = {
  'Smileys': ['😀','😂','🥹','😍','🤩','😎','🤔','😅','😭','🫠','🤯','🥳','😤','🤗','😴','🫡','🤡','💀','👻','🤖','👽','🧠','👀','👁️','🫶','👋','🤙','✌️','🤞','🫰','💪','🦾'],
  'Objects': ['💻','🖥️','⌨️','🖱️','💾','📀','🔧','🛠️','⚙️','💡','📡','🔌','🔋','🖨️','📱','📷','🔑','🗂️','📦','🏷️','📝','📎','✂️','📏','🗑️','🔔','📌','📎','🔗','🔒','🔓','🧲'],
  'Nature': ['🌱','🌿','🌲','🌳','🍃','🍂','🌸','🌺','🌻','🌍','🌙','⭐','☀️','🔥','💧','❄️','🌈','⚡','🌊','🏔️','🌵','🍄','🐝','🦋','🐞','🐠','🐬','🦊','🐱','🐶','🐻','🐼'],
  'Food': ['☕','🍕','🍔','🍟','🌮','🍣','🍰','🍩','🍎','🍊','🍋','🫐','🥑','🍳','🥩','🍜','🧋','🍷','🍺','🥐','🧁','🍪','🍫','🍿','🥤','🍝','🥗','🧃'],
  'Symbols': ['✅','❌','⚠️','🔒','🔓','❤️','💙','💚','💜','🟡','🔴','🟢','➡️','⬆️','🎵','📌','💎','🏆','🚀','🎯','🔥','⭐','💡','🎨','🧩','🔮','🎯','🪄','🎪','🎭'],
}

const COLS = 8
const ROW_HEIGHT = 36

interface FlatItem {
  type: 'category' | 'row'
  category?: string
  icons?: string[]
  source?: Record<string, string>
}

interface FlatEmojiItem {
  type: 'category' | 'row'
  category?: string
  emojis?: string[]
}

function buildFlatIconItems(search: string, source: Record<string, string>, categories: Record<string, string[]>): FlatItem[] {
  const items: FlatItem[] = []
  if (search) {
    const q = search.toLowerCase()
    const matched = Object.keys(source).filter(k => k.includes(q))
    if (matched.length > 0) {
      for (let i = 0; i < matched.length; i += COLS) {
        items.push({ type: 'row', icons: matched.slice(i, i + COLS), source })
      }
    }
    return items
  }
  for (const [cat, keys] of Object.entries(categories)) {
    const validKeys = keys.filter(k => source[k])
    if (validKeys.length === 0) continue
    items.push({ type: 'category', category: cat })
    for (let i = 0; i < validKeys.length; i += COLS) {
      items.push({ type: 'row', icons: validKeys.slice(i, i + COLS), source })
    }
  }
  return items
}

function buildFlatEmojiItems(search: string): FlatEmojiItem[] {
  const items: FlatEmojiItem[] = []
  if (search) {
    const q = search.toLowerCase()
    const all = Object.values(EMOJI_CATEGORIES).flat()
    const matched = all.filter(e => e.includes(q))
    if (matched.length > 0) {
      for (let i = 0; i < matched.length; i += COLS) {
        items.push({ type: 'row', emojis: matched.slice(i, i + COLS) })
      }
    }
    return items
  }
  for (const [cat, emojis] of Object.entries(EMOJI_CATEGORIES)) {
    items.push({ type: 'category', category: cat })
    for (let i = 0; i < emojis.length; i += COLS) {
      items.push({ type: 'row', emojis: emojis.slice(i, i + COLS) })
    }
  }
  return items
}

interface IconPickerProps {
  value: string | null
  onSelect: (iconValue: string | null) => void
  children: React.ReactNode
  align?: 'center' | 'start' | 'end'
  side?: 'bottom' | 'top' | 'left' | 'right'
}

export function IconPicker({ value, onSelect, children, align = 'center', side = 'bottom' }: IconPickerProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'fontawesome' | 'devicons' | 'emoji'>('fontawesome')
  const scrollRef = useRef<HTMLDivElement>(null)

  const currentEmoji = resolvePaneEmoji(value)

  const flatFontAwesome = useMemo(() => buildFlatIconItems(search, nerdIconMap, nerdIconCategories), [search])
  const flatDevIcons = useMemo(() => buildFlatIconItems(search, devIconMap, devIconCategories), [search])
  const flatEmojis = useMemo(() => buildFlatEmojiItems(search), [search])

  const activeItems = tab === 'fontawesome' ? flatFontAwesome : tab === 'devicons' ? flatDevIcons : flatEmojis

  const virtualizer = useVirtualizer({
    count: activeItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => activeItems[index]?.type === 'category' ? 28 : ROW_HEIGHT,
    overscan: 5,
  })

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        virtualizer.measure()
      })
    }
  }, [open])

  function handleSelectIcon(key: string, prefix: string) {
    onSelect(`${prefix}:${key}`)
    setOpen(false)
    setSearch('')
  }

  function handleSelectEmoji(emoji: string) {
    onSelect(`emoji:${emoji}`)
    setOpen(false)
    setSearch('')
  }

  const NerdFontStyle = { fontFamily: "'SymbolsNerdFontMono', monospace" }

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setSearch('') }}>
      <PopoverTrigger
        render={<button />}
        // Opening the picker is not a row/header action: keep the click from
        // bubbling to a pane item's focus handler or a pane header's focus.
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </PopoverTrigger>
      <PopoverContent
        align={align}
        side={side}
        sideOffset={4}
        className="w-72 p-0 overflow-hidden"
        onClick={(e: React.MouseEvent) => e.stopPropagation()}
      >
        <div className="flex flex-col">
          <div className="flex items-center gap-2 px-2.5 py-2 border-b border-border">
            <Icon icon={Search01Icon} size="md" className="text-muted-foreground shrink-0" />
            <input
              autoFocus
              placeholder="Search icons..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            />
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as 'fontawesome' | 'devicons' | 'emoji')}>
            <div className="px-2.5 py-2">
              <TabsList className="w-full">
                <TabsTrigger value="fontawesome" className="flex-1 px-2 text-xs">Font Awesome</TabsTrigger>
                <TabsTrigger value="devicons" className="flex-1 px-2 text-xs">Dev Icons</TabsTrigger>
                <TabsTrigger value="emoji" className="flex-1 px-2 text-xs">Emoji</TabsTrigger>
              </TabsList>
            </div>

            <div
              ref={scrollRef}
              className="h-64 overflow-y-auto px-2.5 pb-2"
            >
              <div
                style={{ height: `${virtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}
              >
                {virtualizer.getVirtualItems().map((virtualRow) => {
                  const item = activeItems[virtualRow.index]
                  if (!item) return null

                  if (item.type === 'category') {
                    return (
                      <div
                        key={`cat-${item.category}`}
                        className="text-[10px] font-medium text-muted-foreground px-0.5 flex items-center"
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: '28px',
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        {item.category}
                      </div>
                    )
                  }

                  if (item.type === 'row' && item.icons) {
                    const prefix = item.source === devIconMap ? 'dev' : 'nerd'
                    return (
                      <div
                        key={`row-${virtualRow.index}`}
                        className="grid grid-cols-8 gap-0.5"
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: `${ROW_HEIGHT}px`,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        {item.icons.map((key) => {
                          const code = item.source?.[key]
                          if (!code) return null
                          const isSelected = value === key || value === `${prefix}:${key}`
                          return (
                            <button
                              key={key}
                              onClick={() => handleSelectIcon(key, prefix)}
                              title={key}
                              className={cn(
                                'size-8 flex items-center justify-center rounded text-lg transition-colors',
                                isSelected ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                              )}
                              data-nerd-font=""
                              style={NerdFontStyle}
                            >
                              {code}
                            </button>
                          )
                        })}
                      </div>
                    )
                  }

                  if (item.type === 'row' && 'emojis' in item && item.emojis) {
                    return (
                      <div
                        key={`row-${virtualRow.index}`}
                        className="grid grid-cols-8 gap-0.5"
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: `${ROW_HEIGHT}px`,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        {item.emojis.map((emoji) => {
                          const isSelected = value === `emoji:${emoji}`
                          return (
                            <button
                              key={emoji}
                              onClick={() => handleSelectEmoji(emoji)}
                              className={cn(
                                'size-8 flex items-center justify-center rounded text-lg transition-colors',
                                isSelected ? 'bg-primary/10' : 'hover:bg-secondary'
                              )}
                            >
                              {emoji}
                            </button>
                          )
                        })}
                      </div>
                    )
                  }

                  return null
                })}
              </div>
            </div>
          </Tabs>
        </div>
      </PopoverContent>
    </Popover>
  )
}
