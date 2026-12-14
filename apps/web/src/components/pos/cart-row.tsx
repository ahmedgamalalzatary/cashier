import { useState } from "react";
import { MessageSquareText, Minus, Plus, Trash2 } from "lucide-react";
import { formatMoney } from "@cashier/web-core/lib/format";
import { cartLineTotal, type PosCartLine } from "@/models/pos-model";

export function CartRow({
  line,
  presets,
  onQuantity,
  onRemove,
  onNote,
}: {
  line: PosCartLine;
  /** The branch's ready-made notes, tapped instead of typed. */
  presets: string[];
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
  onNote: (note: string) => void;
}) {
  // The note is edited as a draft and applied on "تم": applying it re-keys
  // the line, which would otherwise reset the editor on every keystroke.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const openEditor = () => {
    setDraft(line.note ?? "");
    setEditing(true);
  };
  const togglePreset = (text: string) =>
    setDraft((current) => {
      const parts = current
        .split("·")
        .map((part) => part.trim())
        .filter(Boolean);
      return (
        parts.includes(text)
          ? parts.filter((part) => part !== text)
          : [...parts, text]
      ).join(" · ");
    });
  const apply = () => {
    onNote(draft.trim().slice(0, 200));
    setEditing(false);
  };

  return (
    <div className="p-3">
      <div className="flex justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{line.productName}</p>
          <p className="text-xs text-muted">
            {[
              line.sizeName,
              ...line.modifiers.map(
                (modifier) => `${modifier.name} × ${modifier.quantity}`,
              ),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {line.note && !editing && (
            <p className="mt-0.5 break-words text-xs font-medium text-primary">
              ملاحظة: {line.note}
            </p>
          )}
        </div>
        <span className="flex items-start gap-1">
          <span className="tnum font-bold">
            {formatMoney(cartLineTotal(line))}
          </span>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`حذف ${line.productName}`}
            title="حذف الصنف"
            className="rounded-md p-1 text-muted transition-colors hover:bg-danger/10 hover:text-danger"
          >
            <Trash2 className="size-4" />
          </button>
        </span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onQuantity(line.quantity - 1)}
          className="rounded-md border border-line p-1.5"
        >
          <Minus className="size-4" />
        </button>
        <span className="tnum">{line.quantity}</span>
        <button
          type="button"
          onClick={() => onQuantity(line.quantity + 1)}
          className="rounded-md border border-line p-1.5"
        >
          <Plus className="size-4" />
        </button>
        {!editing && (
          <button
            type="button"
            onClick={openEditor}
            aria-label={`ملاحظة ${line.productName}`}
            className="ms-auto inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-muted transition-colors hover:border-primary hover:text-primary"
          >
            <MessageSquareText className="size-3.5" />
            {line.note ? "تعديل الملاحظة" : "ملاحظة"}
          </button>
        )}
      </div>
      {editing && (
        <div className="mt-2 space-y-2 rounded-lg border border-line bg-paper/55 p-2">
          {presets.length > 0 && (
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="ملاحظات جاهزة"
            >
              {presets.map((text) => {
                const chosen = draft
                  .split("·")
                  .map((part) => part.trim())
                  .includes(text);
                return (
                  <button
                    key={text}
                    type="button"
                    aria-pressed={chosen}
                    onClick={() => togglePreset(text)}
                    className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                      chosen
                        ? "border-primary bg-primary text-white"
                        : "border-line bg-surface hover:border-primary"
                    }`}
                  >
                    {text}
                  </button>
                );
              })}
            </div>
          )}
          <input
            aria-label={`نص ملاحظة ${line.productName}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              apply();
            }}
            maxLength={200}
            placeholder="اكتب ملاحظة للتجهيز"
            className="input py-1.5 text-sm"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md px-2.5 py-1 text-xs text-muted hover:text-ink"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={apply}
              className="rounded-md bg-primary px-3 py-1 text-xs font-bold text-white"
            >
              تم
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
