/**
 * Shared side-chat preference vocabulary (types + constants), consumed by
 * BOTH halves: the host exports a live Config schema over these values
 * (index.ts) and the client reads/writes them through the plugin's own
 * fenced /sidechat settings routes. Kept free of schemastery so the browser
 * bundle never pulls the schema runtime in.
 */

/** How a brought-back reply lands in the main conversation. */
export type BringMode = 'draft' | 'context'

/** Where the side-chat panel lives when a side chat is open. */
export type PanelHome = 'floating' | 'sidebar-right'

/** Which conversation view renders an active side chat inside the docked panel. */
export type PanelRenderer = 'embedded' | 'classic'

/** Where a slash command with input (/side <q>, /btw <q>) routes its question. */
export type SlashTarget = 'new' | 'active'

/** Default sandbox / permission policy for newly created side chats. */
export type DefaultPermissionMode = 'read-only' | 'inherit'

/** How the main-chat text-selection menu is triggered. */
export type SelectionMenuTrigger = 'contextmenu' | 'selection'

/** User-facing side-chat preferences. */
export interface SubchatPrefs {
  /** Whether the "look up workspace / parent when needed" switch defaults on. */
  lookupDefault: boolean
  /** Whether selecting text sends it immediately (true) or stages it as an attachment (false). */
  sendImmediately: boolean
  /** Extra prompt appended when the selection is sent immediately (empty = none). */
  defaultPrompt: string
  /** How brought-back content lands: into the composer draft, or as a collapsed context row. */
  bringMode: BringMode
  /** Which container hosts the panel: the classic floating right-edge panel, or the new built-in right sidebar. */
  panelHome: PanelHome
  /** Whether docked active side chats use the official embedded Conversation UI (`embedded`) or the classic lightweight view (`classic`). */
  panelRenderer: PanelRenderer
  /** Whether to register the main-session /side command (/btw is always registered). */
  enableSideCommand: boolean
  /** Whether /side <q> and /btw <q> open a new side chat or continue the active one. */
  slashTarget: SlashTarget
  /** Whether newly created side chats inherit a bounded reference-only snapshot of the main session. */
  inheritParentContext: boolean
  /** Default permission policy for new side chats: read-only sandbox or inherit main session. */
  defaultPermissionMode: DefaultPermissionMode
  /** How the main-chat text-selection menu is triggered: right-click context menu or immediate popup on selection. */
  selectionMenuTrigger: SelectionMenuTrigger
}

/** Fallback prefs used whenever the settings document is unreachable or malformed. */
export const SUBCHAT_PREFS_DEFAULTS: SubchatPrefs = {
  lookupDefault: false,
  sendImmediately: true,
  defaultPrompt: '',
  bringMode: 'draft',
  panelHome: 'sidebar-right',
  panelRenderer: 'embedded',
  enableSideCommand: true,
  slashTarget: 'new',
  inheritParentContext: true,
  defaultPermissionMode: 'read-only',
  selectionMenuTrigger: 'contextmenu',
}
