/**
 * DevStyle's built-in profiles as View ▸ Style Profile first shows them (id ->
 * display name), light and dark in one list sorted by name, the order the menu
 * in `src-tauri/src/menu.rs` uses. Once DevTex has read the shared folder the
 * menu is rebuilt with every available profile, custom ones included. The
 * profiles themselves come from DevStyle (`@devstyle/web`'s built-ins, copied
 * into the shared folder).
 */
export const BUILTIN_MENU_PROFILES: readonly { id: string; name: string }[] = [
  { id: 'default-dark', name: 'Default Dark' },
  { id: 'default-light', name: 'Default Light' },
  { id: 'high-contrast-dark', name: 'High Contrast Dark' },
  { id: 'high-contrast-light', name: 'High Contrast Light' },
  { id: 'paper-dark', name: 'Paper Dark' },
  { id: 'paper-light', name: 'Paper Light' },
  { id: 'solarized-dark', name: 'Solarized Dark' },
  { id: 'solarized-light', name: 'Solarized Light' },
];

/** Menu / command id prefix of the Style Profile entries; the rest is a DevStyle profile id. */
export const STYLE_PROFILE_COMMAND_PREFIX = 'view.styleProfile.';

/** The profile id of a Style Profile menu entry, or null for any other command id. */
export function styleProfileFromCommand(id: string): string | null {
  if (!id.startsWith(STYLE_PROFILE_COMMAND_PREFIX)) return null;
  const rest = id.slice(STYLE_PROFILE_COMMAND_PREFIX.length);
  return /^[a-z0-9-]+$/.test(rest) ? rest : null;
}
