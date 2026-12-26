import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { buttonVariants } from './button'
import { cn } from './cn'

function Tabs(props: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" {...props} />
}

function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return <TabsPrimitive.List data-slot="tabs-list" className={cn('flex shrink-0 items-center gap-1 p-2 min-w-0', className)} {...props} />
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'default' }),
        'rounded-lg text-secondary-foreground data-active:bg-secondary data-active:text-foreground data-disabled:pointer-events-none data-disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return <TabsPrimitive.Panel data-slot="tabs-content" className={cn('min-h-0 outline-none', className)} {...props} />
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
