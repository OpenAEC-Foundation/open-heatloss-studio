/** Open de dialoog tijdens de klik, vóór asynchrone PDF-generatie. */
type FileTarget = {
  name: string;
  createWritable(): Promise<{
    write(blob: Blob): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
};
type Picker = (options: { suggestedName: string }) => Promise<FileTarget>;

export async function saveLocalFile(name: string, create: () => Promise<Blob>) {
  const picker = (window as Window & { showSaveFilePicker?: Picker }).showSaveFilePicker;
  let file: FileTarget | undefined;
  if (picker) {
    try {
      file = await picker.call(window, { suggestedName: name });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null;
      // Ingesloten WebViews kunnen de native dialoog blokkeren.
      if (!(error instanceof DOMException && ["SecurityError", "NotSupportedError"].includes(error.name))) throw error;
    }
  }
  const blob = await create();
  if (file) {
    const stream = await file.createWritable();
    try {
      await stream.write(blob);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => undefined);
      throw error;
    }
    return "Opgeslagen als " + file.name;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  return "Download gestart voor " + name + ". Controleer de map Downloads.";
}
