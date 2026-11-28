export function downloadFile(data: Uint8Array | string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const baseName = (fileName: string) => fileName.replace(/(\.project)?\.(pdf|json)$/i, "") || "form";
