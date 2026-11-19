// The preload provides only non-sensitive platform metadata; no Node APIs are exposed.
const environment = globalThis.window?.devdesk;
export const isMac = environment?.platform === 'darwin';
export const commandKey = isMac ? 'Cmd' : 'Ctrl';
export const platformLabel = `${isMac ? 'macOS' : 'Windows'} ${environment?.arch || ''}`.trim();
