import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  deleteUnusedFilesFn,
  relinkVideosFn,
  scanStorageFn,
} from "@/lib/storage-cleanup.functions";

export const Route = createFileRoute("/_authenticated/admin/storage")({
  head: () => ({ meta: [{ title: "Storage cleanup — CreatorFlow AI" }] }),
  component: StorageCleanupPage,
});

const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export function StorageCleanupPage() {
  const qc = useQueryClient();
  const scanFn = useServerFn(scanStorageFn);
  const deleteFn = useServerFn(deleteUnusedFilesFn);
  const relinkFn = useServerFn(relinkVideosFn);
  const scan = useQuery({
    queryKey: ["admin-storage"],
    queryFn: () => scanFn(),
    refetchOnWindowFocus: false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-storage"] });
  const fail = (e: Error) => toast.error(e.message || "Something went wrong");

  const remove = useMutation({
    mutationFn: (g: { id: string; paths: string[] }) =>
      deleteFn({ data: { groupId: g.id, paths: g.paths } }),
    onSuccess: (r) => void toast.success(`Deleted ${r.files} files (${mb(r.bytes)})`),
    onError: fail,
    onSettled: refresh,
  });
  const relink = useMutation({
    mutationFn: () => relinkFn(),
    onSuccess: (r) => void toast.success(`${r.fixed} videos linked to your account`),
    onError: fail,
    onSettled: refresh,
  });
  const busy = remove.isPending || relink.isPending || scan.isFetching;
  const groups = scan.data?.groups ?? [];
  const lost = scan.data?.lost ?? [];
  const total = groups.reduce((a, g) => a + g.bytes, 0);

  return (
    <div className="max-w-3xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold md:text-4xl">Storage cleanup</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Files nothing in the app uses. Only your own files and the home page's are checked.
          </p>
        </div>
        <Button variant="outline" onClick={refresh} disabled={busy} className="gap-2">
          <RefreshCw className="h-4 w-4" /> Check again
        </Button>
      </header>

      {scan.isLoading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Checking your files…
        </p>
      )}
      {scan.error && <p className="text-sm text-destructive">{scan.error.message}</p>}

      {lost.length > 0 && (
        <section className="glass space-y-3 rounded-2xl border border-border p-5">
          <h2 className="font-semibold">Videos to link first ({lost.length})</h2>
          <p className="text-sm text-muted-foreground">
            These finished videos won't open on another device yet. Their files are safe in storage.
            Nothing is deleted.
          </p>
          <ul className="space-y-1 text-sm">
            {lost.map((l) => (
              <li key={l.videoId} className="flex justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate">{l.title}</span>
                  <span className="text-xs text-muted-foreground">
                    Saved {when(l.savedAt)}, file made {when(l.fileAt)}
                  </span>
                </span>
                <span className="shrink-0 text-muted-foreground">{mb(l.bytes)}</span>
              </li>
            ))}
          </ul>
          <Button onClick={() => relink.mutate()} disabled={busy} className="gap-2">
            <Link2 className="h-4 w-4" /> Link videos
          </Button>
        </section>
      )}

      {scan.data && (
        <p className="text-sm">
          {groups.length ? (
            <>
              You can free <strong>{mb(total)}</strong>.
            </>
          ) : (
            "No unused files found."
          )}
        </p>
      )}
      {groups.map((g) => (
        <section key={g.id} className="glass space-y-3 rounded-2xl border border-border p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">{g.title}</h2>
              <p className="text-sm text-muted-foreground">{g.why}</p>
            </div>
            <div className="shrink-0 text-right text-sm">
              <div className="font-semibold">{mb(g.bytes)}</div>
              <div className="text-muted-foreground">
                {g.paths.length} {g.paths.length === 1 ? "file" : "files"}
              </div>
            </div>
          </div>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer py-1">Show files</summary>
            <ul className="mt-1 max-h-48 space-y-1 overflow-auto break-all">
              {g.paths.map((p) => (
                <li key={p}>{p.slice(p.indexOf("/") + 1)}</li>
              ))}
            </ul>
          </details>
          <Button
            variant="destructive"
            disabled={busy}
            className="gap-2"
            onClick={async () => {
              const ok = await confirmDialog({
                title: `Delete ${g.paths.length} ${g.paths.length === 1 ? "file" : "files"} (${mb(g.bytes)})?`,
                description: `${g.title}. This can't be undone.`,
                confirmText: "Delete for good",
                tone: "destructive",
              });
              if (ok) remove.mutate(g);
            }}
          >
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        </section>
      ))}
    </div>
  );
}
