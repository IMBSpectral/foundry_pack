/** Shown at once while the page is read on the server, so a click always shows something. */
export default function Loading() {
  return (
    <main className="flex h-full flex-1 items-center justify-center p-6" aria-busy="true">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
        Reading every module's numbers…
      </div>
    </main>
  );
}
