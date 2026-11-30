export function resolvePublicBackendOrigin(environment = process.env) {
  const configuredOrigin = environment.PUBLIC_BACKEND_ORIGIN || environment.RENDER_EXTERNAL_URL;
  if (configuredOrigin) return String(configuredOrigin).trim().replace(/\/$/, "");
  if (environment.NODE_ENV === "production") return "https://nl-store.onrender.com";
  return "http://localhost:5000";
}
