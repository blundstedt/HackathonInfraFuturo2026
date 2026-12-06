export function modoDemo() {
  return process.env.PANEL_MODO === "demo" && process.env.VERCEL_ENV !== "production";
}
