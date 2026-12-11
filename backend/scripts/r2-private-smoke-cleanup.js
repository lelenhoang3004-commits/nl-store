export function sanitizeR2SmokeError(error) {
  const code = String(error?.Code || error?.code || error?.name || "R2_ERROR")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, 48);
  const status = Number(error?.$metadata?.httpStatusCode || error?.statusCode || 0);
  return status ? `${code} HTTP_${status}` : code;
}

export function isMissingR2SmokeObject(error) {
  const code = String(error?.name || error?.Code || error?.code || "");
  if (["NoSuchBucket", "NoSuchBucketException"].includes(code)) return false;

  const status = Number(error?.$metadata?.httpStatusCode || error?.statusCode || 0);
  if (status) return status === 404;
  return ["NoSuchKey", "NotFound", "404"].includes(code);
}

export async function readR2AnonymousErrorCode(response, maxBytes = 4096) {
  const reader = response.body?.getReader();
  if (!reader) return "unavailable";
  const chunks = [];
  let total = 0;
  let finished = false;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      const remaining = maxBytes - total;
      const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(Buffer.from(chunk));
      total += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) break;
    }
    const xml = Buffer.concat(chunks).toString("utf8");
    const code = /<Code>\s*([A-Za-z0-9_-]{1,80})\s*<\/Code>/i.exec(xml)?.[1];
    return code || "unavailable";
  } finally {
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function classifyR2AnonymousResponse(status, s3Code) {
  if (Number(status) >= 200 && Number(status) < 300) return "PUBLIC_READ_ALLOWED";
  if (Number(status) === 401 && s3Code === "Unauthorized") return "AUTH_DENIED";
  if (Number(status) === 403 && s3Code === "AccessDenied") return "AUTH_DENIED";
  return "UNVERIFIED";
}

export async function cleanupR2SmokeObject({ client, bucket, key, DeleteObjectCommand, HeadObjectCommand }) {
  let deleteAccepted = false;
  let deleteError = null;
  let verified = false;
  let verifyError = null;

  try {
    if (typeof DeleteObjectCommand !== "function") throw new Error("DELETE_COMMAND_UNAVAILABLE");
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    deleteAccepted = true;
  } catch (error) {
    deleteError = sanitizeR2SmokeError(error);
  }

  try {
    if (typeof HeadObjectCommand !== "function") throw new Error("HEAD_COMMAND_UNAVAILABLE");
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    verifyError = "OBJECT_STILL_PRESENT";
  } catch (error) {
    verified = isMissingR2SmokeObject(error);
    if (!verified) verifyError = sanitizeR2SmokeError(error);
  }

  return { deleteAccepted, deleteError, verified, verifyError };
}
