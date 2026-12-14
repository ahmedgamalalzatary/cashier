"use client";

import { useEffect, useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@cashier/web-core/components/ui/button";
import { Field } from "@cashier/web-core/components/ui/field";
import { Section } from "@cashier/web-core/components/ui/section";
import { ErrorBanner } from "@cashier/web-core/components/ui/states";
import {
  getRefundPasswordStatus,
  setRefundPassword,
} from "@/services/refunds-service";

/**
 * Admin only: the password a cashier must type for every refund in this
 * branch. Until one is set, cashiers cannot record refunds at all.
 */
export function RefundPasswordCard() {
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getRefundPasswordStatus()
      .then((status) => {
        if (!cancelled) setIsSet(status.isSet);
      })
      .catch((cause: Error) => {
        if (!cancelled) setError(cause.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaved(false);
    if (password !== confirm) {
      setError("كلمتا السر غير متطابقتين");
      return;
    }
    setSaving(true);
    try {
      await setRefundPassword(password);
      setIsSet(true);
      setSaved(true);
      setPassword("");
      setConfirm("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر حفظ كلمة السر");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="كلمة سر المرتجع">
      <p className="mb-3 text-sm text-muted">
        {isSet === null
          ? "جارِ التحميل…"
          : isSet
            ? "كلمة السر محددة. يكتبها الكاشير في كل مرتجع؛ يمكنك تغييرها هنا."
            : "لم تُحدد بعد، ولن يستطيع الكاشير تسجيل أي مرتجع حتى تحددها."}
      </p>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field
          label={isSet ? "كلمة السر الجديدة" : "كلمة السر"}
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          minLength={4}
          maxLength={255}
          autoComplete="new-password"
          required
          dir="ltr"
        />
        <Field
          label="تأكيد كلمة السر"
          type="password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          minLength={4}
          maxLength={255}
          autoComplete="new-password"
          required
          dir="ltr"
        />
        <Button type="submit" disabled={saving}>
          <KeyRound className="size-4" />
          {saving ? "جارِ الحفظ…" : isSet ? "تغيير" : "حفظ"}
        </Button>
      </form>
      {error && (
        <div className="mt-3">
          <ErrorBanner>{error}</ErrorBanner>
        </div>
      )}
      {saved && (
        <p role="status" className="mt-3 text-sm text-success">
          تم حفظ كلمة سر المرتجع.
        </p>
      )}
    </Section>
  );
}
