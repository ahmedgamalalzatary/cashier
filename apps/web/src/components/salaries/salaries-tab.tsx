"use client";
import { useCallback, useEffect, useState } from "react";
import { Banknote, Plus, Printer } from "lucide-react";
import type { SalaryMonth, SalaryPayment } from "@cashier/shared";
import { DATA_CHANGED_EVENT } from "@/services/backup-service";
import { Button } from "@cashier/web-core/components/ui/button";
import { ConfirmDialog } from "@cashier/web-core/components/ui/confirm-dialog";
import { DataTable, type DataColumn } from "@cashier/web-core/components/ui/data-table";
import { IconButton } from "@cashier/web-core/components/ui/icon-button";
import { PageHeader } from "@cashier/web-core/components/ui/page-header";
import { Modal } from "@cashier/web-core/components/ui/modal";
import { SelectField } from "@cashier/web-core/components/ui/select-field";
import { EmptyState, ErrorBanner, LoadingState } from "@cashier/web-core/components/ui/states";
import { Table } from "@cashier/web-core/components/ui/table";
import { cairoCalendarDate } from "@cashier/web-core/lib/cairo-date";
import { formatMoney } from "@cashier/web-core/lib/format";
import { PrintSlip } from "@/components/print/print-slip";
import { usePrintSlip } from "@/components/print/use-print-slip";
import { EmployeeModal } from "@/components/employees/employee-modal";
import { SalaryPayslip } from "@/components/salaries/salary-payslip";
import {
  payConfirmationText,
  salaryBlockedLabel,
  salaryPaidSoFar,
  salaryRemainingCell,
} from "@/models/salary-model";
import {
  createSalaryAdjustment,
  createSalaryAdvance,
  getSalaryMonth,
  paySalary,
} from "@/services/salaries-service";

type Row = NonNullable<SalaryMonth["employees"]>[number];

const initialMonth = cairoCalendarDate().slice(0, 7);
export default function SalariesTab({
  active = false,
}: {
  /** True while the tab is the one on screen, so switching to it refreshes. */
  active?: boolean;
}) {
  const [month, setMonth] = useState(initialMonth),
    [data, setData] = useState<SalaryMonth | null>(null);
  const [employeeId, setEmployeeId] = useState(""),
    [kind, setKind] = useState<"advance" | "bonus" | "deduction">("advance");
  const [amount, setAmount] = useState(""),
    [entryDate, setEntryDate] = useState(cairoCalendarDate),
    [note, setNote] = useState("");
  const [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const [paying, setPaying] = useState<Row | null>(null);
  const [payingError, setPayingError] = useState("");
  const {
    printing,
    print: printPayslip,
    printError,
  } = usePrintSlip<SalaryPayment>();
  const [logging, setLogging] = useState(false);
  const [creatingEmployee, setCreatingEmployee] = useState(false);
  const [formError, setFormError] = useState("");
  const clearForm = () => {
    setLogging(false);
    setFormError("");
  };
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getSalaryMonth(month));
      setError("");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }, [month]);
  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);
  useEffect(() => {
    if (!active) return;
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [active, load]);
  useEffect(() => {
    // employee and salary writes anywhere (POS included) refresh the sheet
    const onChange = () => void load();
    window.addEventListener(DATA_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, onChange);
  }, [load]);
  async function selectCreatedEmployee(savedId: string) {
    setFormError("");
    try {
      setData(await getSalaryMonth(month));
      setEmployeeId(savedId);
    } catch (cause) {
      setFormError((cause as Error).message);
    }
  }
  async function addEntry() {
    setSaving(true);
    setFormError("");
    try {
      const body = {
        employeeId: employeeId,
        amount: Number(amount),
        entryDate,
        note: note.trim() || null,
      };
      if (kind === "advance") await createSalaryAdvance(body);
      else await createSalaryAdjustment({ ...body, type: kind });
      setAmount("");
      setNote("");
      setLogging(false);
      await load();
    } catch (cause) {
      setFormError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function pay() {
    if (!paying) return;
    setSaving(true);
    setPayingError("");
    try {
      await paySalary(paying.employeeId, month);
      setPaying(null);
      await load();
    } catch (cause) {
      setPayingError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const columns: DataColumn<Row>[] = [
    {
      key: "employee",
      header: "الموظف",
      mobile: "primary",
      cell: (e) => e.employeeName,
    },
    {
      key: "base",
      header: "الراتب",
      numeric: true,
      cell: (e) => {
        if (e.basePay !== null) return formatMoney(e.basePay);
        const reason = salaryBlockedLabel(e);
        return reason ? (
          <span className="text-muted">{reason}</span>
        ) : (
          "—"
        );
      },
    },
    {
      key: "bonuses",
      header: "المكافآت",
      numeric: true,
      cell: (e) => formatMoney(e.bonuses),
    },
    {
      key: "deductions",
      header: "الخصومات",
      numeric: true,
      cell: (e) => formatMoney(e.deductions),
    },
    {
      key: "advances",
      header: "السلف",
      numeric: true,
      cell: (e) => formatMoney(e.advances),
    },
    {
      key: "paidSoFar",
      header: "صُرف حتى الآن",
      numeric: true,
      cell: (e) => salaryPaidSoFar(e),
    },
    {
      key: "remaining",
      header: "المتبقي",
      numeric: true,
      cell: (e) => {
        const remaining = salaryRemainingCell(e);
        switch (remaining.kind) {
          case "paid":
            return <span className="text-success">تم الصرف</span>;
          case "blocked":
            return remaining.label ? (
              <span className="text-muted">{remaining.label}</span>
            ) : (
              "—"
            );
          default:
            return (
              <span className="font-bold">
                {formatMoney(remaining.value)}
              </span>
            );
        }
      },
    },
    {
      key: "net",
      header: "الصافي",
      numeric: true,
      cell: (e) => (
        <span className="font-bold">
          {e.netPay === null ? "—" : formatMoney(e.netPay)}
        </span>
      ),
    },
    {
      key: "status",
      header: "الحالة",
      cell: (e) =>
        e.payment ? (
          <span className="inline-flex items-center gap-2">
            <span className="text-success">تم الصرف</span>
            <IconButton
              title={`طباعة قسيمة ${e.employeeName}`}
              onClick={() => void printPayslip(e.payment!)}
            >
              <Printer className="size-4" />
            </IconButton>
          </span>
        ) : (
          <Button
            size="sm"
            onClick={() => setPaying(e)}
            disabled={saving || e.netPay === null}
          >
            <Banknote className="size-4" />
            صرف
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="المرتبات والسلف"
        actions={
          <>
            <label className="flex items-center gap-2 text-sm">
              شهر الاستحقاق
              <input
                aria-label="شهر الاستحقاق"
                type="month"
                value={month}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setEntryDate(`${e.target.value}-01`);
                }}
                className="input w-auto"
              />
            </label>
            <Button onClick={() => setLogging(true)}>
              <Plus className="size-4" />
              صرف جزء من الراتب
            </Button>
          </>
        }
      />
      {logging && (
        <Modal
          title="صرف جزء من الراتب"
          open
          onClose={() => clearForm()}
        >
          <div className="grid gap-4 md:grid-cols-2">
          <div>
            <SelectField
              label="الموظف"
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
            >
              <option value="">اختر الموظف</option>
              {data?.employees.map((e) => (
                <option key={e.employeeId} value={e.employeeId}>
                  {e.employeeName}
                </option>
              ))}
            </SelectField>
            <button
              type="button"
              onClick={() => setCreatingEmployee(true)}
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <Plus className="size-3.5" />
              إضافة موظف جديد
            </button>
          </div>
          <SelectField
            label="النوع"
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            <option value="advance">سلفة</option>
            <option value="bonus">مكافأة</option>
            <option value="deduction">خصم</option>
          </SelectField>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">المبلغ</span>
            <input
              aria-label="المبلغ"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="المبلغ"
              className="input tnum"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">التاريخ</span>
            <input
              aria-label="التاريخ"
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="input"
            />
          </label>
          <label className="block space-y-1.5 md:col-span-2">
            <span className="text-sm font-medium">ملاحظات</span>
            <input
              aria-label="ملاحظات"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ملاحظات"
              className="input"
            />
          </label>
        </div>
        {formError && <ErrorBanner className="mt-4">{formError}</ErrorBanner>}
        <Button
          className="mt-4"
          onClick={addEntry}
          disabled={saving || !employeeId || Number(amount) <= 0}
        >
          <Plus className="size-4" />
          تسجيل
        </Button>
        {creatingEmployee && (
          <EmployeeModal
            employee={null}
            onClose={() => setCreatingEmployee(false)}
            onSaved={(savedId) => {
              setCreatingEmployee(false);
              void selectCreatedEmployee(savedId);
            }}
          />
        )}
        </Modal>
      )}
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {printError && <ErrorBanner>{printError}</ErrorBanner>}

      <section className="space-y-3">
        <h2 className="font-bold">كشف رواتب الشهر</h2>
        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            caption="كشف رواتب الشهر"
            rows={data?.employees ?? []}
            rowKey={(e) => e.employeeId}
            rowClassName={(e) => (e.isActive ? undefined : "opacity-60")}
            columns={columns}
            empty={
              <EmptyState
                icon={<Banknote className="size-8" />}
                title="لا توجد رواتب لهذا الشهر"
                description="أضف موظفين براتب شهري لعرض الكشف."
              />
            }
          />
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">حركات الشهر</h2>
        <Table
          headers={[
            "التاريخ",
            "الموظف",
            "النوع",
            "المبلغ",
            "المسجل",
            "ملاحظات",
          ]}
        >
          {data?.advances.map((x) => (
            <tr key={`a-${x.id}`}>
              <td className="px-4 py-3">{x.entryDate}</td>
              <td className="px-4 py-3">{x.employeeName}</td>
              <td className="px-4 py-3">سلفة</td>
              <td className="tnum px-4 py-3">{formatMoney(x.amount)}</td>
              <td className="px-4 py-3">{x.recordedByName}</td>
              <td className="px-4 py-3">{x.note ?? "—"}</td>
            </tr>
          ))}
          {data?.adjustments.map((x) => (
            <tr key={`j-${x.id}`}>
              <td className="px-4 py-3">{x.entryDate}</td>
              <td className="px-4 py-3">{x.employeeName}</td>
              <td className="px-4 py-3">
                {x.type === "bonus" ? "مكافأة" : "خصم"}
              </td>
              <td className="tnum px-4 py-3">{formatMoney(x.amount)}</td>
              <td className="px-4 py-3">{x.recordedByName}</td>
              <td className="px-4 py-3">{x.note ?? "—"}</td>
            </tr>
          ))}
        </Table>
      </section>

      <ConfirmDialog
        open={paying !== null}
        title="صرف الراتب"
        description={
          paying && paying.netPay !== null
            ? payConfirmationText({
                name: paying.employeeName,
                month,
                netPay: paying.netPay,
                unpaidEarlierMonths: paying.unpaidEarlierMonths,
              })
            : undefined
        }
        confirmLabel="صرف الراتب"
        busy={saving}
        error={payingError}
        onConfirm={() => void pay()}
        onCancel={() => {
          setPaying(null);
          setPayingError("");
        }}
      />

      {printing && (
        <PrintSlip>
          <SalaryPayslip payment={printing} />
        </PrintSlip>
      )}
    </div>
  );
}
