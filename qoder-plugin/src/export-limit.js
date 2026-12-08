// Shared by the bridge (host save) and the recorder (stops before the limit).
// Qoder accepts at most 16 MiB of embedded content per save; the margin covers
// the container's final encoder data.
export const MAX_EXPORT_BYTES = 12 * 1024 * 1024;
