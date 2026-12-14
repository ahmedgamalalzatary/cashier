"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { Button } from "@cashier/web-core/components/ui/button";
import { Modal } from "@cashier/web-core/components/ui/modal";
import { ErrorBanner, LoadingState } from "@cashier/web-core/components/ui/states";
import {
  createNotePreset,
  listNotePresets,
  updateNotePreset,
  type NotePreset,
} from "@/services/note-presets-service";

/**
 * Admin only: the ready-made notes cashiers tap on a cart line. A note is
 * turned off rather than deleted, so it can come back.
 */
export function NotePresetsModal({
  onClose,
  onChanged,
}: {
  onClose: () => void;
  /** Called after any change, so the sales page reloads its buttons. */
  onChanged: () => void;
}) {
  const [presets, setPresets] = useState<NotePreset[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = async () => setPresets(await listNotePresets());

  useEffect(() => {
    let cancelled = false;
    listNotePresets()
      .then((rows) => {
        if (!cancelled) setPresets(rows);
      })
      .catch((cause: Error) => {
        if (!cancelled) setError(cause.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function run(change: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await change();
      await load();
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر حفظ التغيير");
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    await run(async () => {
      await createNotePreset(value);
      setText("");
    });
  }

  return (
    <Modal title="الملاحظات الجاهزة" open onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          تظهر الملاحظات المفعّلة أزرارًا على كل صنف في تذكرة الطلب، فيضغطها
          الكاشير بدل كتابتها.
        </p>
        <form onSubmit={add} className="flex gap-2">
          <input
            aria-label="ملاحظة جاهزة جديدة"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={100}
            placeholder="مثال: بدون سكر"
            className="input min-w-0 flex-1"
          />
          <Button type="submit" disabled={busy || !text.trim()}>
            <Plus className="size-4" />
            إضافة
          </Button>
        </form>
        {error && <ErrorBanner>{error}</ErrorBanner>}
        {presets === null ? (
          !error && <LoadingState label="جارِ تحميل الملاحظات…" />
        ) : presets.length === 0 ? (
          <p className="text-sm text-muted">لا توجد ملاحظات جاهزة بعد.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {presets.map((preset) => (
              <li
                key={preset.id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <span className={preset.isActive ? "" : "text-muted line-through"}>
                  {preset.text}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      updateNotePreset(preset.id, { isActive: !preset.isActive }),
                    )
                  }
                  aria-label={`${preset.isActive ? "إيقاف" : "تفعيل"} ${preset.text}`}
                  className="rounded-md border border-line px-2.5 py-1 text-xs hover:border-primary"
                >
                  {preset.isActive ? "إيقاف" : "تفعيل"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
