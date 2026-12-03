/** The web twin (ADR-072, the iPhone app): the browser saves or opens the file. */
export class ShareUnavailableError extends Error {
  constructor() {
    super('Sharing needs a newer app');
    this.name = 'ShareUnavailableError';
  }
}

export async function shareFile(name: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const blob = new Blob([bytes as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
