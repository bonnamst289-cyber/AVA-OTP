import { ApiError } from "@/lib/http";

export interface UploadedFile {
  fileName: string;
  mimeType: string;
  data: Buffer;
}

export function decodeAttachment(value: unknown, maxBytes = 2 * 1024 * 1024): UploadedFile | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object") throw new ApiError(400, "INVALID_ATTACHMENT", "Attachment must be an object.");
  const raw = value as Record<string, unknown>;
  const fileName = typeof raw.fileName === "string" ? raw.fileName.trim().slice(0, 200) : "";
  const mimeType = typeof raw.mimeType === "string" ? raw.mimeType.trim().slice(0, 100) : "";
  const dataBase64 = typeof raw.dataBase64 === "string" ? raw.dataBase64 : "";
  if (!fileName || !mimeType || !dataBase64) throw new ApiError(400, "INVALID_ATTACHMENT", "Attachment requires fileName, mimeType and dataBase64.");
  const cleaned = dataBase64.replace(/^data:[^;]+;base64,/, "");
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(cleaned)) throw new ApiError(400, "INVALID_ATTACHMENT", "Attachment data is not valid base64.");
  const MAX_BASE64 = Math.ceil(maxBytes * 1.4) + 1024;
  if (cleaned.length > MAX_BASE64) throw new ApiError(413, "ATTACHMENT_TOO_LARGE", "Attachment is too large.");
  const data = Buffer.from(cleaned, "base64");
  if (data.length === 0) throw new ApiError(400, "INVALID_ATTACHMENT", "Attachment is empty.");
  if (data.length > maxBytes) throw new ApiError(413, "ATTACHMENT_TOO_LARGE", "Attachment is too large.");
  return { fileName, mimeType, data };
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const index = result.indexOf(",");
      resolve(index >= 0 ? result.slice(index + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
}
