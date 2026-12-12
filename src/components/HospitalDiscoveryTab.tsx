"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, MapPin, Search } from "lucide-react";
import type {
  HospitalQuoteRequest,
  ConsultationRequest,
  HospitalConsultation,
  MedicalCase,
  PassportField,
  SourceDocument,
} from "@/lib/types";
import { ConsultationWorkspace } from "./ConsultationWorkspace";
import {
  HOSPITAL_CITIES,
  HOSPITAL_DIRECTORY,
} from "@/lib/hospital-directory";

interface HospitalDiscoveryTabProps {
  medicalCase: MedicalCase;
  fields: PassportField[];
  documents: SourceDocument[];
  quotes: HospitalQuoteRequest[];
  consultationRequests: ConsultationRequest[];
  consultations: HospitalConsultation[];
  selectedHospitalId: string | null;
  onSelectHospital: (hospitalId: string) => void;
  busy: boolean;
  onRequestQuote: (hospitalId: string) => Promise<void>;
  onLockQuote: (quoteId: string) => Promise<void>;
  onCreateCase: () => void;
}

function formatCurrency(value: number, currency: string): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}

function statusLabel(quote: HospitalQuoteRequest) {
  if (quote.status === "REQUESTED") return "Hospital Request Saved";
  if (quote.status === "CONFIRMED") return "Hospital confirmed";
  if (quote.status === "PRICE_LOCKED") return "Price locked";
  if (quote.status === "DECLINED") return "No quote provided";
  return "Quote expired";
}

function latestQuoteFor(
  quotes: HospitalQuoteRequest[],
  hospitalId: string
): HospitalQuoteRequest | null {
  return (
    quotes
      .filter((quote) => quote.hospital_id === hospitalId)
      .sort(
        (left, right) =>
          Date.parse(right.requested_at) - Date.parse(left.requested_at)
      )[0] ?? null
  );
}

const ILLUSTRATIVE_ESTIMATES: Record<
  string,
  { india_inr: [number, number]; india_usd: [number, number]; united_states_usd: [number, number] }
> = {
  "Total Knee Replacement (TKA)": {
    india_inr: [300_000, 650_000],
    india_usd: [3_500, 7_500],
    united_states_usd: [30_000, 60_000],
  },
  "Cardiac Bypass Surgery (CABG)": {
    india_inr: [500_000, 1_000_000],
    india_usd: [6_000, 12_000],
    united_states_usd: [75_000, 200_000],
  },
  "Spinal Fusion / Microdiscectomy": {
    india_inr: [250_000, 750_000],
    india_usd: [3_000, 9_000],
    united_states_usd: [20_000, 100_000],
  },
  "Total Hip Replacement (THR)": {
    india_inr: [350_000, 750_000],
    india_usd: [4_000, 9_000],
    united_states_usd: [25_000, 60_000],
  },
  "Living Donor Liver Transplant": {
    india_inr: [2_000_000, 4_000_000],
    india_usd: [24_000, 48_000],
    united_states_usd: [500_000, 1_000_000],
  },
  "Bilateral Femto-Laser Cataract Surgery": {
    india_inr: [40_000, 150_000],
    india_usd: [500, 1_800],
    united_states_usd: [3_000, 7_000],
  },
};

type DisplayCurrency = "INR" | "USD";

const HOSPITAL_PRICE_TIERS: Record<
  string,
  { lower: number; upper: number }
> = {
  "aiims-new-delhi": { lower: 0.76, upper: 0.88 },
  "tata-memorial-mumbai": { lower: 0.78, upper: 0.92 },
  "narayana-bengaluru": { lower: 0.82, upper: 0.96 },
  "indraprastha-apollo": { lower: 1.08, upper: 1.24 },
  "medanta-gurugram": { lower: 1.12, upper: 1.28 },
  "kokilaben-mumbai": { lower: 1.12, upper: 1.30 },
  "hinduja-mumbai": { lower: 1.12, upper: 1.30 },
  "manipal-bengaluru": { lower: 1.05, upper: 1.20 },
  "miot-chennai": { lower: 1.10, upper: 1.26 },
  "mgm-chennai": { lower: 1.05, upper: 1.22 },
};

function indicativeHospitalRange(
  hospitalId: string,
  procedure: string
): [number, number] | null {
  const estimate = ILLUSTRATIVE_ESTIMATES[procedure];
  if (!estimate) return null;

  const tier = HOSPITAL_PRICE_TIERS[hospitalId] ?? {
    lower: 0.98,
    upper: 1.12,
  };
  return [
    Math.round((estimate.india_inr[0] * tier.lower) / 1000) * 1000,
    Math.round((estimate.india_inr[1] * tier.upper) / 1000) * 1000,
  ];
}

function formatRange(
  range: [number, number],
  currency: "INR" | "USD"
): string {
  return `${formatCurrency(range[0], currency)}–${formatCurrency(range[1], currency)}`;
}

function quoteTotal(
  quote: HospitalQuoteRequest,
  currency: "INR" | "USD"
): number | null {
  const packageAmount =
    currency === "INR" ? quote.hospital_amount_inr : quote.hospital_amount_usd;
  if (packageAmount === null) return null;
  return (
    packageAmount +
    (quote.additional_charges ?? []).reduce(
      (total, charge) =>
        total + (currency === "INR" ? charge.amount_inr : charge.amount_usd),
      0
    )
  );
}

export function HospitalDiscoveryTab({
  medicalCase,
  fields,
  documents,
  quotes,
  consultationRequests,
  consultations,
  selectedHospitalId,
  onSelectHospital,
  busy,
  onRequestQuote,
  onLockQuote,
  onCreateCase,
}: HospitalDiscoveryTabProps) {
  const [city, setCity] = useState<(typeof HOSPITAL_CITIES)[number]>(
    "All cities"
  );
  const [search, setSearch] = useState("");
  const [displayCurrency, setDisplayCurrency] =
    useState<DisplayCurrency>("INR");
  const [submittingHospitalId, setSubmittingHospitalId] =
    useState<string | null>(null);
  const [quoteSuccess, setQuoteSuccess] = useState<{
    hospitalId: string;
  } | null>(null);
  const [quoteError, setQuoteError] = useState<{
    hospitalId: string;
    message: string;
    caseNotFound: boolean;
  } | null>(null);

  const condition =
    fields.find((field) => field.field_key === "medical_condition")
      ?.extracted_value.condition ??
    fields.find((field) => field.field_key === "uploaded_clinical_note")
      ?.extracted_value.summary ??
    "Not provided";
  const lockedQuote =
    quotes.find((quote) => quote.status === "PRICE_LOCKED") ?? null;
  const selectedHospital =
    HOSPITAL_DIRECTORY.find(
      (hospital) => hospital.id === selectedHospitalId
    ) ?? null;
  const selectedHospitalQuotes = quotes
    .filter((quote) => quote.hospital_id === selectedHospital?.id)
    .sort(
      (left, right) =>
        Date.parse(right.requested_at) - Date.parse(left.requested_at)
    );
  const selectedQuote = selectedHospitalQuotes[0] ?? null;
  const hasConfirmedQuote =
    (selectedQuote?.status === "CONFIRMED" ||
      selectedQuote?.status === "PRICE_LOCKED") &&
    selectedQuote.hospital_amount_inr !== null &&
    selectedQuote.hospital_amount_usd !== null;
  const quoteIsCurrent =
    (selectedQuote?.status === "CONFIRMED" ||
      selectedQuote?.status === "PRICE_LOCKED") &&
    selectedQuote.valid_until !== null &&
    selectedQuote.hospital_amount_inr !== null &&
    selectedQuote.hospital_amount_usd !== null;
  const canLockSelectedQuote =
    quoteIsCurrent &&
    selectedQuote?.status === "CONFIRMED" &&
    selectedQuote.surgeon_reviewed &&
    !quotes.some((quote) => quote.status === "PRICE_LOCKED");
  const [lockError, setLockError] = useState<string | null>(null);
  const [lockSuccess, setLockSuccess] = useState<string | null>(null);
  const [showLockConfirmation, setShowLockConfirmation] = useState(false);
  const priceLockPanelRef = useRef<HTMLElement | null>(null);
  const lockDialogRef = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = lockDialogRef.current;
    if (!dialog) return;
    if (showLockConfirmation && !dialog.open) dialog.showModal();
    if (!showLockConfirmation && dialog.open) dialog.close();
  }, [showLockConfirmation]);
  const illustrativeEstimate =
    ILLUSTRATIVE_ESTIMATES[medicalCase.target_procedure] ?? null;
  const quoteRequested = selectedHospitalQuotes.length > 0;
  const consultationBooked = consultations.some(
    (consultation) =>
      consultation.hospital_id === selectedHospitalId &&
      consultation.appointments.some(
        (appointment) => appointment.status === "CONFIRMED"
      )
  );
  const consultationScheduled =
    consultationBooked ||
    consultationRequests.some(
      (request) =>
        request.hospital_id === selectedHospitalId &&
        (request.status === "SCHEDULED" || request.status === "CONFIRMED")
    );

  const hospitals = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return HOSPITAL_DIRECTORY.filter((hospital) => {
      const matchesCity = city === "All cities" || hospital.city === city;
      const searchableText = [
        hospital.name,
        hospital.city,
        hospital.locality,
        hospital.facilityType,
        ...hospital.specialtyAreas,
      ]
        .join(" ")
        .toLocaleLowerCase();
      return matchesCity && (!query || searchableText.includes(query));
    });
  }, [city, search]);

  return (
    <div className="lb-discovery">
      <header className="lb-discovery-hero">
        <div>
          <p className="lb-discovery-eyebrow">Hospital discovery</p>
          <h1>
            Compare care.
            <span>Choose with clarity.</span>
          </h1>
          <p className="lb-discovery-intro">
            Compare hospitals and request a confirmed price for your treatment.
          </p>
        </div>
        <aside className="lb-request-brief">
          <span>Your treatment</span>
          <strong>{medicalCase.target_procedure}</strong>
          <p>{condition}</p>
        </aside>
      </header>

      <section className="lb-price-context" aria-label="Treatment cost comparison">
        <div>
          <span>India</span>
          <strong>
            {illustrativeEstimate
              ? displayCurrency === "INR"
                ? formatRange(illustrativeEstimate.india_inr, "INR")
                : formatRange(illustrativeEstimate.india_usd, "USD")
              : "Not available"}
          </strong>
          <p>Market-based indicative range</p>
        </div>
        <div>
          <span>United States</span>
          <strong>
            {illustrativeEstimate
              ? formatRange(illustrativeEstimate.united_states_usd, "USD")
              : "Not available"}
          </strong>
        </div>
        <div>
          <span>Platform fee</span>
          <strong>$450 USD</strong>
          <p>Separate from hospital charges · $0 hospital commission.</p>
        </div>
      </section>
      <p className="lb-price-disclaimer">
        Indicative Price – Subject to Hospital Confirmation
      </p>

      <section className="lb-journey-tracker" aria-label="Patient journey">
        <h2>Your care journey</h2>
        <ol>
          {[
            { label: "Hospital Selected", complete: Boolean(selectedHospitalId) },
            { label: "Hospital Request Saved", complete: quoteRequested },
            {
              label: "Price Locked",
              complete: selectedHospitalQuotes.some(
                (quote) => quote.status === "PRICE_LOCKED"
              ),
            },
            { label: "Consultation Scheduled", complete: consultationScheduled },
          ].map((step, index, steps) => (
            <li
              key={step.label}
              className={step.complete ? "is-complete" : ""}
              aria-current={
                !step.complete &&
                (index === 0 || steps[index - 1].complete)
                  ? "step"
                  : undefined
              }
            >
              <span className="lb-journey-step-number">
                {step.complete ? "✓" : index + 1}
              </span>
              <span>{step.label}</span>
            </li>
          ))}
        </ol>
        {consultationScheduled &&
          consultationRequests.some(
            (request) =>
              request.hospital_id === selectedHospitalId &&
              request.status === "SCHEDULED" &&
              request.response_source === "DEMO"
          ) && (
            <p className="lb-journey-demo-note">
              Demo schedule only · not confirmed by the hospital.
            </p>
          )}
      </section>

      <section
        ref={priceLockPanelRef}
        id="price-lock-panel"
        className="lb-price-lock-panel"
        aria-labelledby="price-lock-heading"
      >
        <div className="lb-price-lock-panel-heading">
          <div>
            <p>Price Lock</p>
            <h2 id="price-lock-heading">
              {selectedHospital?.name ?? "Select a hospital"}
            </h2>
            <span>{medicalCase.target_procedure}</span>
          </div>
          <label>
            <span className="sr-only">Hospital selected for Price Lock</span>
            <select
              value={selectedHospitalId ?? ""}
              onChange={(event) => {
                onSelectHospital(event.target.value);
                setLockError(null);
                setLockSuccess(null);
              }}
            >
              <option value="">Choose a hospital</option>
              {HOSPITAL_DIRECTORY.map((hospital) => (
                <option key={hospital.id} value={hospital.id}>
                  {hospital.name} · {hospital.city}
                </option>
              ))}
            </select>
          </label>
        </div>
        {selectedQuote && hasConfirmedQuote ? (
          <div className="lb-price-lock-details">
            <div className="lb-price-lock-summary">
              <span>
                Hospital-confirmed quote · Ref {selectedQuote.confirmation_reference}
              </span>
              <strong>
                {formatCurrency(quoteTotal(selectedQuote, "INR")!, "INR")}
                <small>
                  {" "}
                  · {formatCurrency(quoteTotal(selectedQuote, "USD")!, "USD")}
                </small>
              </strong>
            </div>
            {selectedQuote.status === "PRICE_LOCKED" ? (
              <p>
                Lock date:{" "}
                {selectedQuote.locked_at
                  ? new Date(selectedQuote.locked_at).toLocaleString()
                  : "not available"}
                {" · "}
                Expiry date:{" "}
                {new Date(selectedQuote.valid_until!).toLocaleString()}
              </p>
            ) : (
              <p>
                Valid until{" "}
                {new Date(selectedQuote.valid_until!).toLocaleString()}
              </p>
            )}
            <div className="lb-price-lock-terms">
              <div>
                <strong>Includes</strong>
                <p>{selectedQuote.inclusions.join("; ") || "Not provided"}</p>
              </div>
              <div>
                <strong>Excludes</strong>
                <p>{selectedQuote.exclusions.join("; ") || "Not provided"}</p>
              </div>
            </div>
            {selectedQuote.additional_charges.length > 0 && (
              <p>
                Additional charges:{" "}
                {selectedQuote.additional_charges
                  .map(
                    (charge) =>
                      `${charge.label} (${formatCurrency(charge.amount_inr, "INR")} · ${formatCurrency(charge.amount_usd, "USD")})`
                  )
                  .join("; ")}
              </p>
            )}
          </div>
        ) : selectedHospital ? (
          <p className="lb-price-lock-awaiting" role="status">
            Awaiting Hospital Confirmation
            {selectedQuote?.status === "EXPIRED"
              ? " · Previous quote expired"
              : selectedQuote?.status === "DECLINED"
                ? " · Previous request was declined"
                : ""}
          </p>
        ) : (
          <p className="lb-price-lock-awaiting" role="status">
            Choose a hospital to view its confirmed quote and Price Lock status.
          </p>
        )}
        {selectedQuote?.status === "PRICE_LOCKED" ? (
          <p className="lb-price-lock-status" role="status">
            {lockSuccess ?? "Price Locked"}
          </p>
        ) : (
          <div className="lb-price-lock-action">
            {quoteIsCurrent && !selectedQuote?.surgeon_reviewed && (
              <p>Awaiting clinician sign-off before Price Lock.</p>
            )}
            {lockError && <p className="lb-quote-error" role="alert">{lockError}</p>}
            {lockSuccess && <p className="lb-quote-success" role="status">{lockSuccess}</p>}
            <button
              type="button"
              className="lb-price-lock-button"
              disabled={!canLockSelectedQuote || busy}
              onClick={() => {
                if (!selectedQuote || !canLockSelectedQuote) return;
                setLockError(null);
                setLockSuccess(null);
                setShowLockConfirmation(true);
              }}
            >
              Lock Price
            </button>
          </div>
        )}
        {showLockConfirmation && selectedQuote && (
          <dialog
            ref={lockDialogRef}
            className="lb-lock-confirmation"
            aria-labelledby="lock-confirmation-heading"
            onCancel={(event) => {
              event.preventDefault();
              setShowLockConfirmation(false);
            }}
          >
            <h3 id="lock-confirmation-heading">Confirm Price Lock</h3>
            <p>
              Lock the hospital-confirmed price for{" "}
              <strong>{medicalCase.target_procedure}</strong> at{" "}
              <strong>{selectedQuote.hospital_name}</strong>?
            </p>
            <strong className="lb-lock-confirmation-amount">
              {formatCurrency(quoteTotal(selectedQuote, "INR")!, "INR")}
              {" · "}
              {formatCurrency(quoteTotal(selectedQuote, "USD")!, "USD")}
            </strong>
            <p>
              This locks the confirmed quote until{" "}
              {selectedQuote.valid_until
                ? new Date(selectedQuote.valid_until).toLocaleString()
                : "its listed expiry"}.
            </p>
            {lockError && (
              <p className="lb-quote-error" role="alert">
                {lockError}
              </p>
            )}
            <div>
              <button
                type="button"
                className="lb-lock-cancel-button"
                disabled={busy}
                onClick={() => setShowLockConfirmation(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="lb-price-lock-button"
                disabled={busy || !canLockSelectedQuote}
                onClick={async () => {
                  setLockError(null);
                  try {
                    await onLockQuote(selectedQuote.quote_id);
                    setLockSuccess("Price locked successfully.");
                    setShowLockConfirmation(false);
                  } catch (reason) {
                    setLockError(
                      reason instanceof Error
                        ? reason.message
                        : "Price Lock could not be completed."
                    );
                  }
                }}
              >
                {busy ? "Locking..." : "Confirm Price Lock"}
              </button>
            </div>
          </dialog>
        )}
      </section>

      <div className="lb-discovery-controls">
        <label className="lb-hospital-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Search hospitals</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search hospitals, cities, or specialties"
          />
        </label>
        <label className="lb-city-filter">
          <span>City</span>
          <select
            value={city}
            onChange={(event) =>
              setCity(event.target.value as (typeof HOSPITAL_CITIES)[number])
            }
          >
            {HOSPITAL_CITIES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <div className="lb-currency-toggle" aria-label="Display currency">
          <span>Currency</span>
          <button
            type="button"
            className={displayCurrency === "INR" ? "active" : ""}
            aria-pressed={displayCurrency === "INR"}
            onClick={() => setDisplayCurrency("INR")}
          >
            INR
          </button>
          <button
            type="button"
            className={displayCurrency === "USD" ? "active" : ""}
            aria-pressed={displayCurrency === "USD"}
            onClick={() => setDisplayCurrency("USD")}
          >
            USD
          </button>
        </div>
        <p>
          {hospitals.length} {hospitals.length === 1 ? "hospital" : "hospitals"}
        </p>
      </div>

      <div className="lb-directory-heading">
        <span>Hospital</span>
        <span>Treatment price</span>
        <span>Your next step</span>
      </div>

      <div className="lb-hospital-list">
        {hospitals.map((hospital) => {
          const quote = latestQuoteFor(quotes, hospital.id);
          const hasConfirmedQuote =
            quote &&
            ["CONFIRMED", "PRICE_LOCKED"].includes(quote.status) &&
            quote.hospital_amount_inr !== null &&
            quote.hospital_amount_usd !== null;
          const canRequest =
            !quote ||
            quote.status === "DECLINED" ||
            quote.status === "EXPIRED";
          const indicativeInrRange = indicativeHospitalRange(
            hospital.id,
            medicalCase.target_procedure
          );
          const indicativeUsdRange = indicativeInrRange
            ? ([
                Math.round(indicativeInrRange[0] / 83 / 100) * 100,
                Math.round(indicativeInrRange[1] / 83 / 100) * 100,
              ] as [number, number])
            : null;
          const indicativeRange =
            displayCurrency === "INR"
              ? indicativeInrRange
              : indicativeUsdRange;

          return (
            <article className="lb-hospital-row" key={hospital.id}>
              <div className="lb-hospital-identity">
                <div>
                  <h2>{hospital.name}</h2>
                  <p>
                    <MapPin aria-hidden="true" />
                    {hospital.locality} · {hospital.city}
                  </p>
                  <span className="lb-hospital-type">{hospital.facilityType}</span>
                  <span className="lb-hospital-specialties">
                    {hospital.specialtyAreas.join(" · ")}
                  </span>
                  <a
                    href={hospital.officialUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Official website <ArrowUpRight aria-hidden="true" />
                  </a>
                </div>
              </div>

              <div className="lb-price-pair">
                {hasConfirmedQuote ? (
                  <>
                    <strong>
                      {formatCurrency(
                        quoteTotal(quote, displayCurrency)!,
                        displayCurrency
                      )}
                    </strong>
                    <span>{statusLabel(quote)}</span>
                    <details className="lb-quote-terms">
                      <summary>Price details</summary>
                      <p>
                        Package: {formatCurrency(quote.hospital_amount_inr!, "INR")} ·{" "}
                        {formatCurrency(quote.hospital_amount_usd!, "USD")}
                      </p>
                      {quote.additional_charges?.map((charge) => (
                        <p key={`${quote.quote_id}:${charge.label}`}>
                          {charge.label}: {formatCurrency(charge.amount_inr, "INR")} ·{" "}
                          {formatCurrency(charge.amount_usd, "USD")}
                        </p>
                      ))}
                      <p>
                        Valid until{" "}
                        {quote.valid_until
                          ? new Date(quote.valid_until).toLocaleDateString()
                          : "not provided"}
                      </p>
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
                      {quote.confirmation_reference && (
                        <p>Hospital reference: {quote.confirmation_reference}</p>
                      )}
                    </details>
                  </>
                ) : indicativeRange ? (
                  <>
                    <strong>
                      {formatRange(indicativeRange, displayCurrency)}
                    </strong>
                    <span>Indicative range · subject to confirmation</span>
                    {quote ? <span>{statusLabel(quote)}</span> : null}
                  </>
                ) : (
                  <>
                    <strong>Request Hospital</strong>
                    <span>
                      {quote ? statusLabel(quote) : "Reliable range unavailable"}
                    </span>
                  </>
                )}
              </div>

              <div className="lb-hospital-actions">
                {canRequest ? (
                  <button
                    type="button"
                    className="lb-request-quote-button"
                    disabled={busy || submittingHospitalId !== null}
                    onClick={async () => {
                      setSubmittingHospitalId(hospital.id);
                      setQuoteError(null);
                      setQuoteSuccess(null);
                      try {
                        await onRequestQuote(hospital.id);
                        setQuoteSuccess({
                          hospitalId: hospital.id,
                        });
                      } catch (reason) {
                        setQuoteError({
                          hospitalId: hospital.id,
                          message:
                            reason instanceof Error
                              ? reason.message
                              : "Hospital request failed.",
                          caseNotFound:
                            reason instanceof Error &&
                            reason.name === "CasePassportNotFoundError",
                        });
                      } finally {
                        setSubmittingHospitalId(null);
                      }
                    }}
                  >
                    {submittingHospitalId === hospital.id
                      ? "Sending Request..."
                      : "Request Hospital"}
                  </button>
                ) : null}
                {quoteSuccess?.hospitalId === hospital.id && (
                  <p className="lb-quote-success" role="status">
                    Hospital Request Saved · Awaiting Quote
                  </p>
                )}
                {quoteError?.hospitalId === hospital.id && (
                  <p className="lb-quote-error" role="alert">
                    {quoteError.message}
                  </p>
                )}
                {quoteError?.hospitalId === hospital.id &&
                  quoteError.caseNotFound && (
                    <button
                      type="button"
                      className="lb-request-quote-button"
                      onClick={onCreateCase}
                    >
                      Create a Case Passport
                    </button>
                  )}
                {quote?.status === "PRICE_LOCKED" ? (
                  <span className="lb-locked-label">Price locked</span>
                ) : (
                  <button
                    type="button"
                    className="lb-price-lock-button"
                    disabled={busy}
                    onClick={() => {
                      onSelectHospital(hospital.id);
                      setLockError(null);
                      setLockSuccess(null);
                      requestAnimationFrame(() =>
                        priceLockPanelRef.current?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        })
                      );
                    }}
                  >
                    Review Price Lock
                  </button>
                )}
                {(!quote || !["CONFIRMED", "PRICE_LOCKED"].includes(quote.status)) && (
                  <span className="lb-price-lock-note">
                    Awaiting Hospital Confirmation
                  </span>
                )}
                {quote?.status === "CONFIRMED" && !quote.surgeon_reviewed && (
                  <span className="lb-price-lock-note">
                    Available after clinician review
                  </span>
                )}
              </div>
            </article>
          );
        })}
        {hospitals.length === 0 && (
          <div className="lb-empty-directory">
            <h2>No hospitals found</h2>
            <p>Try a different city or specialty.</p>
          </div>
        )}
      </div>

      {consultationRequests.length > 0 && (
        <section
          className="lb-patient-consultation-status"
          aria-label="Consultation request status"
        >
          <h2>Your consultation requests</h2>
          <div>
            {consultationRequests.map((request) => (
              <article key={request.request_id}>
                <div>
                  <strong>
                    {request.hospital_name} · {request.requested_procedure}
                  </strong>
                  <p>
                    {request.doctor_name || "Doctor not specified"} · Preferred{" "}
                    {new Date(request.preferred_at).toLocaleString()}
                  </p>
                  {request.meeting_at && (
                    <p className="lb-patient-meeting-time">
                      Meeting: {new Date(request.meeting_at).toLocaleString()}
                    </p>
                  )}
                  {request.meeting_details && <p>{request.meeting_details}</p>}
                  {request.status === "REQUESTED" && (
                    <p className="lb-request-pending-note">
                      Request saved · awaiting hospital response.
                    </p>
                  )}
                  {request.response_note && <p>{request.response_note}</p>}
                  {request.meeting_url && (
                    <a
                      href={request.meeting_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View meeting details
                    </a>
                  )}
                </div>
                <span
                  className={
                    request.response_source === "DEMO"
                      ? "is-demo"
                      : "is-status"
                  }
                >
                  {request.status === "REQUESTED"
                    ? "Awaiting hospital response"
                    : `${request.response_source === "DEMO" ? "Demo " : request.response_source === "HOSPITAL" ? "Hospital " : ""}${request.status === "CONFIRMED" ? "Scheduled" : request.status.charAt(0) + request.status.slice(1).toLowerCase()}`}
                </span>
                {request.response_source === "DEMO" && (
                  <small>Simulated status · not an actual hospital confirmation</small>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {lockedQuote && (
        <ConsultationWorkspace
          medicalCase={medicalCase}
          quote={lockedQuote}
          documents={documents}
        />
      )}
    </div>
  );
}
