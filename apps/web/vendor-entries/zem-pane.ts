/**
 * Vendor entry — shared @zem/pane instance. Bundles the pane package (and its
 * @zem/keybinding dependency) but keeps react external, so the app and every
 * pane extension share the same paneRegistry/paneRendererRegistry singletons.
 */
export * from '@zem/pane'
