"use client";

import Script from "next/script";
import { useCallback, useEffect, useMemo, useState } from "react";
import { HOSPITAL_DIRECTORY } from "@/lib/hospital-directory";
import type {
  ConsultationAppointment,
  ConsultationAppointmentSlot,
  ConsultationMessage,
  HospitalQuoteRequest,
  MedicalCase,
  PlatformFeePayment,
  SourceDocument,
} from "@/lib/types";

interface ConsultationWorkspaceProps {
  medicalCase: MedicalCase;
  quote: HospitalQuoteRequest;
  documents: SourceDocument[];
}

interface RazorpayCheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  theme: { color: string };
  modal?: { ondismiss?: () => void };
  handler: (response: RazorpayCheckoutResponse) => void;
}

declare global {
  interface Window {
    Razorpay?: new (
      options: RazorpayCheckoutOptions
    ) => { open: () => void };
  }
}

interface ConsultationView {
  consultation_id: string;
  hospital_id: string;
  document_ids: string[];
  opened_at: string;
  messages: ConsultationMessage[];
  appointments: ConsultationAppointment[];
  consent_active: boolean;
}

interface PaymentView {
  status: "INITIALIZING" | "CREATED" | "PAID";
  amount_minor: number;
  currency: string;
  paid_at: string | null;
}

interface HospitalPaymentView {
  status:
    | "INITIALIZING"
    | "CREATED"
    | "VERIFY_PENDING"
    | "CAPTURED"
    | "TRANSFER_PENDING"
    | "SETTLEMENT_PENDING"
    | "PAID"
    | "TRANSFER_FAILED";
  amount_minor: number;
  currency: "INR";
  transfer_status: string | null;
  settlement_status: string | null;
  captured_at: string | null;
  paid_at: string | null;
}

function isPaid(
  payment: Pick<PlatformFeePayment, "status"> | PaymentView | null
): boolean {
  return payment?.status === "PAID";
}

function isHospitalPaymentSettled(
  payment: HospitalPaymentView | null
): boolean {
  return (
    payment?.status === "PAID" &&
    payment.transfer_status === "processed" &&
    payment.settlement_status === "settled"
  );
}

function hospitalPaymentStatus(payment: HospitalPaymentView | null): string {
  if (!payment) return "Not paid";
  switch (payment.status) {
    case "INITIALIZING":
      return "Preparing checkout";
    case "CREATED":
      return "Checkout ready";
    case "VERIFY_PENDING":
      return "Verifying captured payment";
    case "CAPTURED":
      return "Payment captured";
    case "TRANSFER_PENDING":
      return "Transfer pending";
    case "SETTLEMENT_PENDING":
      return "Hospital settlement pending";
    case "PAID":
      return "Settled to hospital";
    case "TRANSFER_FAILED":
      return "Transfer needs support";
  }
}

function formatCurrency(value: number, currency: "INR" | "USD"): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}

export function ConsultationWorkspace({
  medicalCase,
  quote,
  documents,
}: ConsultationWorkspaceProps) {
  const [payment, setPayment] = useState<PaymentView | null>(null);
  const [checkoutAvailable, setCheckoutAvailable] = useState(false);
  const [hospitalPayment, setHospitalPayment] =
    useState<HospitalPaymentView | null>(null);
  const [hospitalCheckoutAvailable, setHospitalCheckoutAvailable] =
    useState(false);
  const [scriptReady, setScriptReady] = useState(false);
  const [checkoutActive, setCheckoutActive] = useState(false);
  const [consultation, setConsultation] = useState<ConsultationView | null>(
    null
  );
  const [slots, setSlots] = useState<ConsultationAppointmentSlot[]>([]);
  const [selectedDocuments, setSelectedDocuments] = useState<string[]>([]);
  const [messageConsent, setMessageConsent] = useState(false);
  const [documentConsent, setDocumentConsent] = useState(false);
  const [messageDraft, setMessageDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const hospital = useMemo(
    () => HOSPITAL_DIRECTORY.find((entry) => entry.id === quote.hospital_id),
    [quote.hospital_id]
  );
  const caseDocuments = useMemo(
    () =>
      documents.filter((document) => document.case_id === medicalCase.case_id),
    [documents, medicalCase.case_id]
  );
  const additionalCharges = quote.additional_charges ?? [];
  const hospitalTotalInr =
    (quote.hospital_amount_inr ?? 0) +
    additionalCharges.reduce((total, charge) => total + charge.amount_inr, 0);
  const hospitalTotalUsd =
    (quote.hospital_amount_usd ?? 0) +
    additionalCharges.reduce((total, charge) => total + charge.amount_usd, 0);
  const totalUsdWithPlatformFee =
    quote.hospital_amount_usd === null
      ? null
      : hospitalTotalUsd + quote.platform_facilitation_fee_usd;

  const loadConsultation = async () => {
    const response = await fetch(
      `/api/consultations?case_id=${encodeURIComponent(medicalCase.case_id)}&quote_id=${encodeURIComponent(quote.quote_id)}`,
      { cache: "no-store" }
    );
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Unable to load consultation workspace.");
    }
    setConsultation(data.consultation ?? null);
    setSlots(data.slots ?? []);
  };

  const loadPayments = useCallback(async (applyToState = true) => {
    const response = await fetch(
      `/api/payments?quote_id=${encodeURIComponent(quote.quote_id)}`,
      { cache: "no-store" }
    );
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Unable to load payment status.");
    }
    if (applyToState) {
      setPayment(data.payment ?? null);
      setHospitalPayment(data.hospital_payment ?? null);
      setCheckoutAvailable(Boolean(data.checkout_available));
      setHospitalCheckoutAvailable(
        Boolean(data.hospital_checkout_available)
      );
    }
    return data;
  }, [quote.quote_id]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await loadPayments(false);
        if (cancelled) return;
        setPayment(data.payment ?? null);
        setHospitalPayment(data.hospital_payment ?? null);
        setCheckoutAvailable(Boolean(data.checkout_available));
        setHospitalCheckoutAvailable(
          Boolean(data.hospital_checkout_available)
        );
        if (data.payment?.status === "PAID") {
          const consultationResponse = await fetch(
            `/api/consultations?case_id=${encodeURIComponent(medicalCase.case_id)}&quote_id=${encodeURIComponent(quote.quote_id)}`,
            { cache: "no-store" }
          );
          const consultationData = await consultationResponse.json();
          if (!consultationResponse.ok) {
            throw new Error(
              consultationData.error || "Unable to load consultation workspace."
            );
          }
          if (cancelled) return;
          setConsultation(consultationData.consultation ?? null);
          setSlots(consultationData.slots ?? []);
        }
      } catch (reason) {
        if (!cancelled) {
          setError(
            reason instanceof Error
              ? reason.message
              : "Unable to load payment status."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [loadPayments, medicalCase.case_id, quote.quote_id]);

  const handleCheckout = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_order",
          quote_id: quote.quote_id,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Payment order unavailable.");
      if (data.payment?.status === "PAID") {
        setPayment(data.payment);
        await loadPayments();
        await loadConsultation();
        return;
      }
      if (!scriptReady || !window.Razorpay) {
        throw new Error("Razorpay Checkout did not load. No payment was taken.");
      }

      const checkout = new window.Razorpay({
        key: data.key_id,
        amount: data.amount,
        currency: data.currency,
        name: "LuminBridge",
        description: "Patient facilitation fee · consultation access",
        order_id: data.order_id,
        theme: { color: "#173e32" },
        modal: {
          ondismiss: () => setCheckoutActive(false),
        },
        handler: (checkoutResponse) => {
          setCheckoutActive(false);
          setBusy(true);
          void (async () => {
            try {
              const verificationResponse = await fetch("/api/payments", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "verify_checkout",
                  razorpay_order_id: checkoutResponse.razorpay_order_id,
                  razorpay_payment_id: checkoutResponse.razorpay_payment_id,
                  razorpay_signature: checkoutResponse.razorpay_signature,
                }),
              });
              const verification = await verificationResponse.json();
              if (!verificationResponse.ok) {
                throw new Error(
                  verification.error || "Razorpay payment could not be verified."
                );
              }
              setPayment(verification.payment);
              setNotice("Captured payment verified. Consultation access is now available.");
              await loadPayments();
              await loadConsultation();
            } catch (reason) {
              setError(
                reason instanceof Error
                  ? reason.message
                  : "Razorpay payment could not be verified."
              );
            } finally {
              setBusy(false);
            }
          })();
        },
      });
      setCheckoutActive(true);
      checkout.open();
    } catch (reason) {
      setCheckoutActive(false);
      setError(
        reason instanceof Error ? reason.message : "Checkout could not start."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleHospitalCheckout = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_hospital_order",
          quote_id: quote.quote_id,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Hospital payment is unavailable.");
      }
      if (data.hospital_payment?.status === "PAID") {
        setHospitalPayment(data.hospital_payment);
        return;
      }
      setHospitalPayment(data.hospital_payment ?? hospitalPayment);
      if (!scriptReady || !window.Razorpay) {
        throw new Error("Razorpay Checkout did not load. No hospital payment was taken.");
      }
      if (!data.key_id || !data.order_id) {
        throw new Error("Razorpay did not return a valid hospital order.");
      }

      const checkout = new window.Razorpay({
        key: data.key_id,
        amount: data.amount,
        currency: data.currency,
        name: "LuminBridge",
        description: "Hospital treatment payment · routed to hospital",
        order_id: data.order_id,
        theme: { color: "#173e32" },
        modal: {
          ondismiss: () => setCheckoutActive(false),
        },
        handler: (checkoutResponse) => {
          setCheckoutActive(false);
          void (async () => {
            setBusy(true);
            try {
              const verificationResponse = await fetch("/api/payments", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "verify_hospital_checkout",
                  razorpay_order_id: checkoutResponse.razorpay_order_id,
                  razorpay_payment_id: checkoutResponse.razorpay_payment_id,
                  razorpay_signature: checkoutResponse.razorpay_signature,
                }),
              });
              const verification = await verificationResponse.json();
              if (!verificationResponse.ok) {
                throw new Error(
                  verification.error || "Hospital payment could not be verified."
                );
              }
              setHospitalPayment(verification.hospital_payment);
              if (verification.hospital_payment?.status === "PAID") {
                setNotice(
                  "Razorpay Route confirms the hospital payment has settled. You can now request a hospital slot."
                );
                await loadConsultation();
              } else {
                setNotice(
                  "Payment captured. Razorpay Route settlement is still pending; appointment requests remain locked."
                );
              }
            } catch (reason) {
              setError(
                reason instanceof Error
                  ? reason.message
                  : "Hospital payment could not be verified."
              );
            } finally {
              setBusy(false);
            }
          })();
        },
      });
      setCheckoutActive(true);
      checkout.open();
    } catch (reason) {
      setCheckoutActive(false);
      setError(
        reason instanceof Error
          ? reason.message
          : "Hospital checkout could not start."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshPayments = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await loadPayments();
      await loadConsultation();
      if (data.hospital_payment?.status === "PAID") {
        setNotice("Razorpay Route confirms the hospital payment has settled.");
      } else if (data.hospital_payment) {
        setNotice(
          "Hospital payment is not fully settled yet. Booking remains unavailable."
        );
      } else {
        setNotice("Payment status refreshed.");
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Payment status could not be refreshed."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleOpenConsultation = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/consultations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "open_consultation",
          case_id: medicalCase.case_id,
          quote_id: quote.quote_id,
          consent_to_messages_and_appointments: messageConsent,
          document_ids: selectedDocuments,
          consent_to_documents: documentConsent,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Consultation could not be opened.");
      }
      setConsultation(data.consultation);
      setNotice("Your consent is active. The selected hospital team can now receive consultation requests.");
      await loadConsultation();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Consultation could not be opened."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!consultation || !messageDraft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/consultations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "patient_message",
          consultation_id: consultation.consultation_id,
          message: messageDraft,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Message could not be sent.");
      }
      setConsultation((current) =>
        current
          ? { ...current, messages: [...current.messages, data.message] }
          : current
      );
      setMessageDraft("");
      setNotice("Message sent to the selected hospital's connected care team.");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Message could not be sent."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRequestAppointment = async (slotId: string) => {
    if (!consultation) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/consultations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_appointment",
          consultation_id: consultation.consultation_id,
          slot_id: slotId,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Appointment request could not be sent.");
      }
      await loadConsultation();
      setNotice("Appointment requested. It is not booked until the hospital confirms it.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Appointment request could not be sent."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    setError(null);
    try {
      await loadConsultation();
      await loadPayments();
      setNotice("Hospital updates refreshed.");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Refresh failed."
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <section className="lb-consultation">
        <p className="lb-consultation-loading">Checking secure consultation access…</p>
      </section>
    );
  }

  return (
    <section className="lb-consultation" aria-labelledby="lb-consultation-title">
      {((checkoutAvailable && !isPaid(payment)) ||
        (hospitalCheckoutAvailable &&
          isPaid(payment) &&
          !isHospitalPaymentSettled(hospitalPayment))) && (
        <Script
          src="https://checkout.razorpay.com/v1/checkout.js"
          strategy="afterInteractive"
          onReady={() => setScriptReady(true)}
          onError={() => {
            setScriptReady(false);
            setError("Razorpay Checkout failed to load. No payment was taken.");
          }}
        />
      )}
      <header className="lb-consultation-heading">
        <div>
          <span>After Price Lock · consultation access</span>
          <h2 id="lb-consultation-title">
            Speak with the
            <em> {hospital?.name ?? "selected hospital"} team.</em>
          </h2>
          <p>
            A verified $450 USD facilitation payment unlocks a direct, consented
            consultation workspace. The hospital treatment charge remains separate.
          </p>
        </div>
        <div className="lb-consultation-fee">
          <span>Platform fee</span>
          <strong>$450</strong>
          <small>USD · separate from hospital charges</small>
        </div>
      </header>

      <p className="lb-consultation-emergency" role="note">
        Not for emergencies or medical advice. For urgent help, contact local
        emergency services directly.
      </p>

      <section className="lb-final-bill" aria-label="Confirmed price and final bill">
        <header>
          <div>
            <span>Hospital-confirmed · price locked</span>
            <h3>Your treatment bill</h3>
          </div>
          <p>
            Valid until{" "}
            {quote.valid_until
              ? new Date(quote.valid_until).toLocaleDateString()
              : "not provided"}
          </p>
        </header>
        <dl>
          <div>
            <dt>Hospital treatment package</dt>
            <dd>
              {quote.hospital_amount_inr === null ||
              quote.hospital_amount_usd === null
                ? "Not confirmed"
                : `${formatCurrency(quote.hospital_amount_inr, "INR")} · ${formatCurrency(quote.hospital_amount_usd, "USD")}`}
            </dd>
          </div>
          {additionalCharges.map((charge) => (
            <div key={`${quote.quote_id}:${charge.label}`}>
              <dt>{charge.label}</dt>
              <dd>
                {formatCurrency(charge.amount_inr, "INR")} ·{" "}
                {formatCurrency(charge.amount_usd, "USD")}
              </dd>
            </div>
          ))}
          <div>
            <dt>LuminBridge facilitation fee</dt>
            <dd>$450.00 USD</dd>
          </div>
          <div className="lb-final-bill-total">
            <dt>Hospital payment</dt>
            <dd>
              {quote.hospital_amount_inr === null
                ? "Not confirmed"
                : formatCurrency(hospitalTotalInr, "INR")}
            </dd>
          </div>
          <div className="lb-final-bill-total">
            <dt>Total across both payments</dt>
            <dd>
              {totalUsdWithPlatformFee === null
                ? "Not confirmed"
                : `${formatCurrency(totalUsdWithPlatformFee, "USD")} equivalent`}
            </dd>
          </div>
        </dl>
        {additionalCharges.length === 0 && (
          <p className="lb-final-bill-note">
            The hospital did not itemize additional charges. Excluded services
            are not included in this payment; confirm them with the hospital.
          </p>
        )}
        <p className="lb-final-bill-note">
          Two separate payments: hospital charges in INR through Razorpay Route
          to its linked account, and the $450 USD LuminBridge fee. No currency
          conversion is applied between them.
        </p>
        <details>
          <summary>Inclusions and exclusions</summary>
          <p>
            Includes:{" "}
            {quote.inclusions.length
              ? quote.inclusions.join("; ")
              : "Not provided"}
          </p>
          <p>
            Excludes:{" "}
            {quote.exclusions.length
              ? quote.exclusions.join("; ")
              : "Not provided"}
          </p>
        </details>
      </section>

      {error && <p className="lb-consultation-error" role="alert">{error}</p>}
      {notice && <p className="lb-consultation-notice" role="status">{notice}</p>}

      {!isPaid(payment) ? (
        <div className="lb-consultation-paywall">
          <div>
            <span className="lb-consultation-step">01 / Facilitation fee</span>
            <h3>
              {payment?.status === "CREATED"
                ? "Continue secure checkout."
                : "Unlock your hospital consultation."}
            </h3>
            <p>
              Payment is offered only for this hospital-confirmed, clinician-approved
              Price-Locked quotation. No clinical records or patient details are
              sent to Razorpay.
            </p>
            {!checkoutAvailable && (
              <p className="lb-consultation-unavailable">
                Checkout is unavailable until Razorpay USD credentials and this
                hospital&apos;s authenticated consultation connection are configured.
                No payment can be made yet.
              </p>
            )}
          </div>
          <button
            type="button"
            className="lb-consultation-primary"
            disabled={
              !checkoutAvailable ||
              !scriptReady ||
              busy ||
              checkoutActive ||
              payment?.status === "INITIALIZING"
            }
            onClick={() => void handleCheckout()}
          >
            {payment?.status === "INITIALIZING"
              ? "Preparing secure checkout…"
              : busy
                ? "Connecting…"
                : "Pay $450 USD"}
          </button>
        </div>
      ) : (
        <>
          <div className="lb-consultation-paid">
            <span>Payment verified</span>
            <strong>$450.00 USD</strong>
            <small>
              {payment?.paid_at
                ? `Captured ${new Date(payment.paid_at).toLocaleString()}`
                : "Razorpay-confirmed captured payment"}
            </small>
          </div>

          {!consultation ? (
            <div className="lb-consultation-consent">
              <div>
                <span className="lb-consultation-step">02 / Choose access</span>
                <h3>What would you like to share?</h3>
                <p>
                  Consultation messages and appointment requests go only to this
                  hospital&apos;s authenticated care team. You decide which records
                  to share; no other Case Passport documents are included.
                </p>
              </div>
              <label className="lb-consent-choice">
                <input
                  type="checkbox"
                  checked={messageConsent}
                  onChange={(event) => setMessageConsent(event.target.checked)}
                />
                <span>
                  I authorize the selected hospital care team to receive and respond
                  to my consultation messages and appointment requests.
                </span>
              </label>
              <fieldset className="lb-document-picker">
                <legend>Optional · select documents for this hospital</legend>
                {caseDocuments.length === 0 ? (
                  <p>No patient documents are currently attached to this Case Passport.</p>
                ) : (
                  caseDocuments.map((document) => (
                    <label key={document.document_id}>
                      <input
                        type="checkbox"
                        checked={selectedDocuments.includes(document.document_id)}
                        onChange={(event) =>
                          setSelectedDocuments((current) =>
                            event.target.checked
                              ? [...current, document.document_id]
                              : current.filter((id) => id !== document.document_id)
                          )
                        }
                      />
                      <span>
                        {document.title}
                        <small>{document.doc_type} · {document.page_count} page(s)</small>
                      </span>
                    </label>
                  ))
                )}
              </fieldset>
              {selectedDocuments.length > 0 && (
                <label className="lb-consent-choice">
                  <input
                    type="checkbox"
                    checked={documentConsent}
                    onChange={(event) => setDocumentConsent(event.target.checked)}
                  />
                  <span>
                    I explicitly consent to share only the {selectedDocuments.length} selected
                    document{selectedDocuments.length === 1 ? "" : "s"} with this
                    hospital&apos;s care team for consultation.
                  </span>
                </label>
              )}
              <button
                type="button"
                className="lb-consultation-primary"
                disabled={
                  busy ||
                  !messageConsent ||
                  (selectedDocuments.length > 0 && !documentConsent)
                }
                onClick={() => void handleOpenConsultation()}
              >
                {busy ? "Opening…" : "Open consultation"}
              </button>
            </div>
          ) : (
            <div className="lb-consultation-room">
              <section
                className="lb-hospital-payment"
                aria-label="Hospital treatment payment"
              >
                <div>
                  <span className="lb-consultation-step">02 / Hospital payment</span>
                  <h3>Pay the confirmed hospital amount</h3>
                  <p>
                    The INR payment is routed to this hospital&apos;s linked
                    Razorpay account. Booking stays unavailable until Razorpay
                    confirms settlement.
                  </p>
                </div>
                <div className="lb-hospital-payment-amount">
                  <span>Status</span>
                  <strong>{hospitalPaymentStatus(hospitalPayment)}</strong>
                  <span>Due to hospital</span>
                  <strong>{formatCurrency(hospitalTotalInr, "INR")}</strong>
                </div>
                {isHospitalPaymentSettled(hospitalPayment) ? (
                  <p className="lb-hospital-payment-settled" role="status">
                    Hospital payment settled
                    {hospitalPayment?.paid_at
                      ? ` · ${new Date(hospitalPayment.paid_at).toLocaleString()}`
                      : ""}
                  </p>
                ) : (
                  <div className="lb-hospital-payment-actions">
                    {(!hospitalPayment ||
                      hospitalPayment.status === "CREATED") && (
                      <button
                        type="button"
                        className="lb-consultation-primary"
                        disabled={
                          !hospitalCheckoutAvailable ||
                          !scriptReady ||
                          busy ||
                          checkoutActive
                        }
                        onClick={() => void handleHospitalCheckout()}
                      >
                        {busy
                          ? "Connecting…"
                          : hospitalPayment
                            ? `Continue · ${formatCurrency(hospitalTotalInr, "INR")}`
                            : `Pay hospital · ${formatCurrency(hospitalTotalInr, "INR")}`}
                      </button>
                    )}
                    {hospitalPayment &&
                      [
                        "VERIFY_PENDING",
                        "CAPTURED",
                        "TRANSFER_PENDING",
                        "SETTLEMENT_PENDING",
                        "TRANSFER_FAILED",
                      ].includes(hospitalPayment.status) && (
                        <button
                          type="button"
                          className="lb-consultation-secondary"
                          disabled={busy}
                          onClick={() => void handleRefreshPayments()}
                        >
                          Refresh Route status
                        </button>
                      )}
                    {hospitalPayment?.status === "TRANSFER_FAILED" && (
                      <p className="lb-consultation-unavailable">
                        Razorpay did not confirm the linked-account transfer.
                        Do not retry the charge; contact support for reconciliation.
                      </p>
                    )}
                    {hospitalPayment?.status === "INITIALIZING" && (
                      <p className="lb-consultation-unavailable">
                        A hospital payment order is still being prepared. Refresh
                        shortly; no second order can be created.
                      </p>
                    )}
                    {!hospitalCheckoutAvailable && (
                      <p className="lb-consultation-unavailable">
                        Hospital payment stays unavailable until explicitly
                        enabled, Razorpay Route and INR payments are approved,
                        and this hospital&apos;s linked account is configured.
                        No hospital payment was taken.
                      </p>
                    )}
                  </div>
                )}
              </section>

              <div className="lb-consultation-room-heading">
                <div>
                  <span className="lb-consultation-step">03 / Hospital care team</span>
                  <h3>Consultation workspace</h3>
                  <p>
                    Human-to-human messages. Replies appear only when received from
                    the connected hospital team.
                  </p>
                </div>
                <button
                  type="button"
                  className="lb-consultation-secondary"
                  disabled={busy}
                  onClick={() => void handleRefresh()}
                >
                  Refresh hospital updates
                </button>
              </div>

              {!consultation.consent_active && (
                <p className="lb-consultation-unavailable">
                  Hospital access is revoked. Messages, appointments, and selected
                  documents are blocked until you restore consent in the Consent Vault.
                </p>
              )}

              <div className="lb-consultation-grid">
                <section className="lb-consultation-thread" aria-label="Consultation messages">
                  <h4>Secure message thread</h4>
                  <div className="lb-message-list" aria-live="polite">
                    {consultation.messages.length === 0 ? (
                      <p className="lb-consultation-empty">
                        No messages yet. Your first message will be sent to the
                        selected hospital team.
                      </p>
                    ) : (
                      consultation.messages.map((message) => (
                        <article
                          key={message.message_id}
                          className={`lb-message ${message.sender_role === "PATIENT" ? "is-patient" : "is-hospital"}`}
                        >
                          <span>
                            {message.sender_role === "PATIENT" ? "You" : "Hospital care team"}
                          </span>
                          <p>{message.message}</p>
                          <time dateTime={message.sent_at}>
                            {new Date(message.sent_at).toLocaleString()}
                          </time>
                        </article>
                      ))
                    )}
                  </div>
                  <form onSubmit={(event) => void handleSendMessage(event)}>
                    <label htmlFor="lb-consultation-message">Message the hospital team</label>
                    <textarea
                      id="lb-consultation-message"
                      value={messageDraft}
                      maxLength={4000}
                      disabled={busy || !consultation.consent_active}
                      onChange={(event) => setMessageDraft(event.target.value)}
                      placeholder="Write a question for the hospital team…"
                      required
                    />
                    <button
                      type="submit"
                      className="lb-consultation-primary"
                      disabled={
                        busy ||
                        !consultation.consent_active ||
                        !messageDraft.trim()
                      }
                    >
                      Send message
                    </button>
                  </form>
                </section>

                <section className="lb-consultation-calendar" aria-label="Hospital appointment scheduling">
                  <h4>Hospital calendar</h4>
                  <p>
                    Slots are supplied by the hospital. A request is not an
                    appointment until the hospital confirms it.
                  </p>
                  {slots.length === 0 ? (
                    <p className="lb-consultation-empty">
                      No future slots have been published by this hospital. Refresh
                      later; no placeholder times are shown.
                    </p>
                  ) : (
                    <ul>
                      {slots.map((slot) => (
                        <li key={slot.slot_id}>
                          <span>
                            {new Date(slot.starts_at).toLocaleString()}
                            <small>
                              {Intl.DateTimeFormat().resolvedOptions().timeZone}
                            </small>
                          </span>
                          <button
                            type="button"
                            disabled={
                              busy ||
                              !consultation.consent_active ||
                              !isHospitalPaymentSettled(hospitalPayment)
                            }
                            onClick={() =>
                              void handleRequestAppointment(slot.slot_id)
                            }
                          >
                            Request
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!isHospitalPaymentSettled(hospitalPayment) && (
                    <p className="lb-consultation-unavailable">
                      Settle the hospital payment above before requesting a slot.
                      The hospital must still confirm the appointment.
                    </p>
                  )}
                  {consultation.appointments.length > 0 && (
                    <div className="lb-appointment-list">
                      <h5>Your requests</h5>
                      {consultation.appointments.map((appointment) => {
                        const slot = slots.find(
                          (entry) => entry.slot_id === appointment.slot_id
                        );
                        return (
                          <article key={appointment.appointment_id}>
                            <strong>
                              {appointment.status === "CONFIRMED"
                                ? "Confirmed"
                                : appointment.status === "DECLINED"
                                  ? "Not confirmed"
                                  : "Awaiting hospital confirmation"}
                            </strong>
                            {slot && (
                              <span>{new Date(slot.starts_at).toLocaleString()}</span>
                            )}
                            {appointment.status === "CONFIRMED" &&
                              appointment.meeting_url && (
                                <a
                                  href={appointment.meeting_url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Join confirmed meeting
                                </a>
                              )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
