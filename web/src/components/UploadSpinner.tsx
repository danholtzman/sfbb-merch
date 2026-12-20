/** A small spinning ring shown while an image upload is in progress. */
export function UploadSpinner({ overlay = false }: { overlay?: boolean }) {
 return <span className={`upload-spinner${overlay ? " is-overlay" : ""}`} aria-hidden="true" data-testid="upload-spinner" />;
}
