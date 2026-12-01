// The limits of a document's attachments and the states of an upload. No imports: the
// fixtures and the plain-Node seed read this module too.

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
export const MAX_ATTACHMENTS_PER_DOCUMENT = 25

// Files a writer has picked or dropped that are not stored yet (the form's pending
// files), and the in-flight and failed states of an upload. Only the reference route and
// tests use these; they never reach the database.
export type AttachmentUploadState =
    | { kind: 'pending' }
    | { kind: 'uploading'; percent: number }
    | { kind: 'failed'; message: string }
