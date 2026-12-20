export type Theme = "light" | "dark";
export const THEME_STORAGE_KEY = "sfbb:theme";
// Runs before first paint so a saved choice never flashes the other appearance.
// Without a saved choice the stylesheet follows the device setting.
export const themeBootScript = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
