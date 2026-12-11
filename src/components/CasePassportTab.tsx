"use client";

import { useState } from "react";
import { Check, Edit3, FileText, ScanSearch } from "lucide-react";
import type {
  MedicalCase,
  PassportField,
  SourceDocument,
  VerificationStatus,
} from "@/lib/types";

interface CasePassportTabProps {
  medicalCase: MedicalCase;
  documents: SourceDocument[];
  fields: PassportField[];
  busy: boolean;
  onVerifyField: (
    fieldId: string,
    status: VerificationStatus,
    editedValue?: Record<string, string>
  ) => Promise<void>;
  onExtractRecord: (payload: {
    case_id: string;
    document_title: string;
    doc_type: string;
    document_text: string;
  }) => Promise<void>;
}

export function CasePassportTab({
  medicalCase,
  documents,
  fields,
  busy,
  onVerifyField,
  onExtractRecord,
}: CasePassportTabProps) {
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(
    fields[0]?.field_id ?? null
  );
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string>("");
  const [showExtractor, setShowExtractor] = useState(false);
  const [docTitle, setDocTitle] = useState("");
  const [docText, setDocText] = useState("");

  const selectedField =
    fields.find((f) => f.field_id === selectedFieldId) ?? fields[0] ?? null;

  const activeDoc =
    documents.find((d) => d.document_id === selectedField?.source_document_id) ??
    documents[0] ??
    null;

  const activePage =
    activeDoc?.pages.find((p) => p.page === (selectedField?.source_page ?? 1)) ??
    activeDoc?.pages[0] ??
    null;

  const unverifiedCount = fields.filter(
    (f) => f.verification_status === "UNVERIFIED"
  ).length;

  const handleStartEdit = (field: PassportField) => {
    setEditingFieldId(field.field_id);
    const primaryValue =
      field.extracted_value.value ??
      Object.entries(field.extracted_value)
        .map(([k, v]) => `${k}: ${v}`)
        .join(" | ");
    setEditDraft(primaryValue);
  };

  const handleSaveEdit = async (field: PassportField) => {
    await onVerifyField(field.field_id, "PATIENT_EDITED", {
      ...field.extracted_value,
      value: editDraft,
    });
    setEditingFieldId(null);
  };

  return (
    <div className="space-y-8">
      <div className="grid gap-6 border-b border-[#dfe4dc] pb-7 md:grid-cols-[1fr_280px] md:items-end">
        <div>
        <p className="text-sm font-semibold text-[#667169]">
          Your information
          </p>
        <h1 className="mt-2 max-w-3xl font-serif text-4xl leading-tight font-medium tracking-tight text-[#102019] md:text-5xl">
          Your Case Passport
          </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#525855]">
          Review the details you entered and confirm what is correct.
          </p>
        </div>
      <div className="rounded-xl border border-[#dfe4dc] bg-white px-5 py-4">
        <p className="text-base font-semibold text-[#173e32]">
          {fields.length === 0
            ? "No details yet"
            : unverifiedCount > 0
              ? `${unverifiedCount} details to review`
              : "Details reviewed"}
        </p>
        <p className="mt-1 text-sm text-[#667169]">
          Your information is not a medical assessment.
        </p>
        </div>
      </div>

    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#dfe4dc] bg-[#edf4ef] px-5 py-4">
      <p className="text-base font-medium text-[#173e32]">
        {unverifiedCount > 0
          ? "Confirm or edit each detail before sharing."
          : "You can update any detail at any time."}
      </p>
      <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowExtractor((prev) => !prev)}
          className="min-h-11 rounded-lg bg-[#173e32] px-5 py-2.5 text-base font-semibold text-white hover:bg-[#10291f] cursor-pointer"
          >
            {showExtractor
            ? "Close"
            : "Add report details"}
          </button>
        </div>
    </div>

    {showExtractor && (
      <div className="rounded-xl border border-[#dfe4dc] bg-white p-6">
          <div className="flex items-center justify-between">
            <div>
            <h2 className="text-xl font-semibold text-[#102019]">
              Add details from a report
              </h2>
            <p className="mt-1 text-base text-[#525855]">
              Extracted details are unconfirmed until you review them.
              </p>
            </div>
          </div>

        <div className="mt-5 grid gap-4">
          <label className="text-base font-medium text-[#525855]">
            Report title
            <input
              type="text"
              value={docTitle}
              onChange={(event) => setDocTitle(event.target.value)}
              placeholder="For example, discharge summary"
              className="mt-2 w-full rounded-lg border border-[#dfe4dc] bg-[#faf9f6] px-4 py-3 text-base text-[#141715] focus:border-[#173e32] focus:bg-white focus:outline-none"
            />
          </label>
          <label className="text-base font-medium text-[#525855]">
            Report text
            <textarea
              rows={5}
              value={docText}
              onChange={(event) => setDocText(event.target.value)}
              placeholder="Paste text from the report you want organized."
              className="mt-2 w-full rounded-lg border border-[#dfe4dc] bg-[#faf9f6] px-4 py-3 text-base text-[#141715] focus:border-[#173e32] focus:bg-white focus:outline-none"
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-[#667169]">
              File uploads are not available here yet.
            </p>
            <button
              type="button"
              disabled={busy || !docTitle.trim() || !docText.trim()}
              onClick={() =>
                onExtractRecord({
                  case_id: medicalCase.case_id,
                  document_title: docTitle.trim(),
                  doc_type: "CLINICAL_RECORD",
                  document_text: docText.trim(),
                })
              }
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#173e32] px-5 py-2.5 text-base font-semibold text-white transition hover:bg-[#10291f] disabled:opacity-50 cursor-pointer"
            >
              <ScanSearch className="h-4 w-4" />
              Organize report details
            </button>
          </div>
        </div>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <section className="overflow-hidden rounded-xl border border-[#dfe4dc] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4e4df] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <FileText className="h-5 w-5 text-[#173e32]" />
                <div>
                  <p className="text-lg font-semibold text-[#102019]">
                    {activeDoc?.title ?? "Your case details"}
                  </p>
                  <p className="text-sm text-[#667169]">
                    Entered by you
                  </p>
                </div>
              </div>
            </div>

            {activePage?.lines.length ? (
              <ul className="divide-y divide-[#e4e4df]">
                {activePage.lines.map((line, index) => {
                  const isHighlighted =
                    line.highlight_key === selectedField?.field_id;
                  return (
                    <li
                      key={`${line.text}-${index}`}
                      className={`px-5 py-4 text-base leading-relaxed ${
                        isHighlighted
                          ? "bg-[#edf4ef] font-medium text-[#173e32]"
                          : "text-[#28352d]"
                      }`}
                    >
                      {line.text}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="p-5 text-base text-[#667169]">
                Add report details when you are ready.
              </p>
            )}
          </section>
        </div>

        <div className="space-y-4 lg:col-span-5">
          <div className="flex items-baseline justify-between">
            <h2 className="font-serif text-2xl font-medium text-[#102019]">
              Your details
            </h2>
            <span className="text-sm text-[#667169]">
              {fields.length} items
            </span>
          </div>

          <div className="divide-y divide-[#E4E4DF] overflow-hidden rounded-xl border border-[#E4E4DF] bg-white">
            {fields.map((field) => {
              const isSelected = selectedField?.field_id === field.field_id;
              const isEditing = editingFieldId === field.field_id;
              const isConfirmed = field.verification_status !== "UNVERIFIED";

              return (
                <div
                  key={field.field_id}
                  onClick={() => setSelectedFieldId(field.field_id)}
                  className={`cursor-pointer p-4 transition-colors ${
                    isSelected
                      ? "bg-[#EDF4F1]/60"
                      : "bg-white hover:bg-[#FAF9F6]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-[#141715]">
                        {field.label}
                      </h3>
                    </div>

                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#525855] shrink-0">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isConfirmed
                            ? "bg-[#11382F]"
                            : "border border-[#525855] bg-transparent"
                        }`}
                      />
                      {field.verification_status === "PATIENT_CONFIRMED"
                        ? "Confirmed"
                        : field.verification_status === "PATIENT_EDITED"
                        ? "Edited"
                        : "Unverified"}
                    </span>
                  </div>

                  {!isEditing ? (
                    <dl className="mt-3 space-y-2 text-base text-[#141715]">
                      {Object.entries(field.extracted_value).map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-sm text-[#667169]">{k}</dt>
                          <dd className="font-medium">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <div
                      className="mt-3 space-y-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        className="w-full rounded-lg border border-[#173e32] bg-white px-3 py-2 text-base text-[#141715] focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSaveEdit(field)}
                          className="min-h-10 rounded-lg bg-[#173e32] px-4 py-2 text-sm font-semibold text-white hover:bg-[#10291f] cursor-pointer"
                        >
                          Save Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingFieldId(null)}
                          className="min-h-10 rounded-lg border border-[#dfe4dc] bg-white px-4 py-2 text-sm font-medium text-[#525855] hover:text-[#141715] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    className="mt-3.5 flex items-center justify-between gap-2 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-sm text-[#667169]">
                      Source · page {field.source_page}
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          onVerifyField(field.field_id, "PATIENT_CONFIRMED")
                        }
                        className={`inline-flex min-h-10 items-center gap-1 rounded-lg px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                          field.verification_status === "PATIENT_CONFIRMED"
                            ? "bg-[#EDF4F1] text-[#11382F]"
                            : "bg-[#11382F] text-white hover:bg-[#0D2B24]"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        Confirm
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStartEdit(field)}
                        className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-[#dfe4dc] bg-white px-4 py-2 text-sm font-medium text-[#525855] hover:border-[#141715]/30 hover:text-[#141715] cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
