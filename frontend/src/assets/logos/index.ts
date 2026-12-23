import bearMarkDarkUrl from "./bear-mark-dark.svg";
import bearMarkLightUrl from "./bear-mark-light.svg";
import bearTabDarkUrl from "./bear-tab-dark.svg";
import bearTabLightUrl from "./bear-tab-light.svg";
import lotus20aUrl from "./lotus-20a-royal-crown-duotone.svg";
import lotus20cUrl from "./lotus-20c-obsidian-heart-duotone.svg";

export const PRIMARY_BRAND_LOGOS = { dark: bearMarkDarkUrl, light: bearMarkLightUrl } as const;
/** On its own tile, because the browser's tab bar does not follow the app's theme. */
export const TAB_ICONS = { dark: bearTabDarkUrl, light: bearTabLightUrl } as const;
export const BACKUP_BRAND_LOGOS = { dark: lotus20aUrl, light: lotus20cUrl } as const;
