/**
 * Chat and class-space attachment limit in MB. Must match the backend's CHAT_ATTACHMENT_MAX_MB
 * (set VITE_CHAT_ATTACHMENT_MAX_MB at build time when you change it there).
 */
export const chatAttachmentMaxMb = Number(import.meta.env.VITE_CHAT_ATTACHMENT_MAX_MB) || 10;
export const chatAttachmentMaxBytes = chatAttachmentMaxMb * 1024 * 1024;
/** Photos above the attachment limit are still read so they can be resized in the browser. */
export const maxPhotoReadBytes = 80 * 1024 * 1024;
