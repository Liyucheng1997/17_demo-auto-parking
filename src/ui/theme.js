/** 画布类组件的取色：直接读取 styles.css 的变量，明暗主题自动跟随。 */

const VARS = {
  text: "--text", text2: "--text-2", text3: "--text-3", fill: "--fill", fillHover: "--fill-hover",
  panel: "--panel", line: "--line", primary: "--primary", reverse: "--reverse", danger: "--danger", success: "--success",
};
let cache = null;

export function theme() {
  if (!cache) {
    const style = getComputedStyle(document.documentElement);
    cache = Object.fromEntries(Object.entries(VARS).map(([k, v]) => [k, style.getPropertyValue(v).trim()]));
    const dark = document.documentElement.dataset.theme === "dark";
    cache.text4 = dark ? "#58585c" : "#b4b4ba";
    cache.caution = dark ? "#ffd60a" : "#e0a100";
    cache.forwardBand = dark ? "rgba(10,132,255,0.14)" : "rgba(0,113,227,0.07)";
    cache.reverseBand = dark ? "rgba(255,159,10,0.16)" : "rgba(232,117,0,0.1)";
  }
  return cache;
}

export function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  cache = null;
}
