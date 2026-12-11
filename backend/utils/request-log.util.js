export function safeRequestPath(request) {
  const rawPath = request?.path || request?.originalUrl || "/";
  const path = String(rawPath).split(/[?#]/, 1)[0];
  return (path || "/")
    .replace(/(\/media\/private\/)[^/]+/gi, "$1[REDACTED]")
    .replace(/[\r\n"\\]/g, (character) => encodeURIComponent(character))
    .slice(0, 2048);
}

export function redactLogSecrets(value) {
  return String(value ?? "")
    .replace(/([?&](?:code|state|access_token|refresh_token|id_token|token)=)[^&\s"'<>]*/gi, "$1[REDACTED]")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, "$1[REDACTED]");
}
