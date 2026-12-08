// The preload provides only non-sensitive platform metadata; no Node APIs are exposed.
// In Qoder the bridge describes the host; shortcuts are handled by the page.
const environment = globalThis.window?.devdesk;
const clientPlatform = globalThis.navigator?.userAgentData?.platform || globalThis.navigator?.platform || globalThis.navigator?.userAgent || '';
const hostPlatforms = { linux: 'Linux', win32: 'Windows', darwin: 'macOS' };
export const isMac = /mac|iphone|ipad|ipod/i.test(clientPlatform);
export const commandKey = isMac ? 'Cmd' : 'Ctrl';
export const platformLabel = ['Qoder', `${hostPlatforms[environment?.platform] || environment?.platform || ''} ${environment?.arch || ''}`.trim()].filter(Boolean).join(' · ');
