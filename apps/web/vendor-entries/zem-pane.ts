/**
 * Vendor entry — shared @zem-sh/pane instance. Bundles the pane package (and its
 * @zem-sh/keybinding dependency) but keeps react external, so the app and every
 * pane extension share the same paneRegistry/paneRendererRegistry singletons.
 */
export * from '@zem-sh/pane'
