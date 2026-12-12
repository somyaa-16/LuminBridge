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
import {
  getOriginCountryId,
  getProcedureArea,
  INTERNATIONAL_HOSPITALS,
  ORIGIN_COUNTRIES,
  type OriginCountryId,
} from "@/lib/international-hospital-directory";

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
  const localeByCurrency: Record<string, string> = {
    AED: "en-AE",
    AUD: "en-AU",
    CAD: "en-CA",
    GBP: "en-GB",
    INR: "en-IN",
    USD: "en-US",
  };
  return new Intl.NumberFormat(localeByCurrency[currency] ?? "en-US", {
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

function originHospitalsFor(
  countryId: OriginCountryId,
  city: string,
  procedure: string
) {
  const area = getProcedureArea(procedure);
  return INTERNATIONAL_HOSPITALS.filter(
    (hospital) =>
      hospital.countryId === countryId &&
      hospital.city === city &&
      (!area || hospital.procedureAreas.includes(area))
  );
}

type DisplayCurrency = "INR" | "USD";

interface ExchangeRatesResponse {
  result: string;
  time_last_update_utc: string;
  rates: Record<string, number>;
}

function isExchangeRatesResponse(
  value: unknown
): value is ExchangeRatesResponse {
  if (typeof value !== "object" || value === null) return false;
  const response = value as Partial<ExchangeRatesResponse>;
  return (
    response.result === "success" &&
    typeof response.time_last_update_utc === "string" &&
    typeof response.rates === "object" &&
    response.rates !== null
  );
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
  const [originCountryId, setOriginCountryId] = useState<OriginCountryId>(
    () => getOriginCountryId(medicalCase.home_country)
  );
  const [originCity, setOriginCity] = useState(
    ""
  );
  const [originHospitalId, setOriginHospitalId] = useState("");
  const [comparisonIndiaIds, setComparisonIndiaIds] = useState<string[]>([]);
  const [comparisonShown, setComparisonShown] = useState(false);
  const [exchangeRates, setExchangeRates] = useState<Record<string, number> | null>(
    null
  );
  const [exchangeRateUpdatedAt, setExchangeRateUpdatedAt] = useState<
    string | null
  >(null);
  const [exchangeRateError, setExchangeRateError] = useState<string | null>(null);
  const [exchangeRateLoading, setExchangeRateLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const loadExchangeRates = async () => {
      try {
        const response = await fetch("https://open.er-api.com/v6/latest/INR", {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error("The currency conversion rate could not be loaded.");
        }
        const payload: unknown = await response.json();
        if (!isExchangeRatesResponse(payload)) {
          throw new Error("The currency conversion service returned invalid data.");
        }
        const currencies = ["AED", "AUD", "CAD", "GBP", "USD"];
        const selectedRates = Object.fromEntries(
          currencies.map((currency) => [currency, payload.rates[currency]])
        );
        if (
          currencies.some(
            (currency) =>
              typeof selectedRates[currency] !== "number" ||
              !Number.isFinite(selectedRates[currency]) ||
              selectedRates[currency] <= 0
          )
        ) {
          throw new Error("The currency conversion service returned incomplete rates.");
        }
        setExchangeRates(selectedRates);
        setExchangeRateUpdatedAt(payload.time_last_update_utc);
        setExchangeRateError(null);
      } catch (reason) {
        if (controller.signal.aborted) return;
        setExchangeRateError(
          reason instanceof Error
            ? reason.message
            : "The currency conversion rate could not be loaded."
        );
      } finally {
        if (!controller.signal.aborted) setExchangeRateLoading(false);
      }
    };
    void loadExchangeRates();
    return () => controller.abort();
  }, []);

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
  const originCountry =
    ORIGIN_COUNTRIES.find((country) => country.id === originCountryId) ??
    ORIGIN_COUNTRIES[0];
  const availableOriginCities = originCountry.cities.filter(
    (cityName) =>
      originHospitalsFor(
        originCountryId,
        cityName,
        medicalCase.target_procedure
      ).length > 0
  );
  const originHospitals = originHospitalsFor(
    originCountryId,
    originCity,
    medicalCase.target_procedure
  );
  const selectedOriginHospital =
    originHospitals.find((hospital) => hospital.id === originHospitalId) ?? null;
  const selectedIndiaComparisonHospitals = comparisonIndiaIds
    .map((hospitalId) =>
      HOSPITAL_DIRECTORY.find((hospital) => hospital.id === hospitalId)
    )
    .filter((hospital) => hospital !== undefined);
  const originCurrencyRate = exchangeRates?.[originCountry.currency] ?? null;
  const originSelectionComplete = Boolean(
    originCity && selectedOriginHospital
  );
  const indiaSelectionComplete = comparisonIndiaIds.length > 0;
  const comparisonReady =
    originSelectionComplete &&
    indiaSelectionComplete &&
    Boolean(medicalCase.target_procedure.trim());
  const toggleIndiaComparison = (hospitalId: string) => {
    setComparisonIndiaIds((current) =>
      current.includes(hospitalId)
        ? current.filter((id) => id !== hospitalId)
        : [...current, hospitalId]
    );
    setComparisonShown(false);
  };
  const requestHospitalQuote = async (hospitalId: string) => {
    setSubmittingHospitalId(hospitalId);
    setQuoteError(null);
    setQuoteSuccess(null);
    try {
      await onRequestQuote(hospitalId);
      setQuoteSuccess({ hospitalId });
    } catch (reason) {
      setQuoteError({
        hospitalId,
        message:
          reason instanceof Error ? reason.message : "Hospital request failed.",
        caseNotFound:
          reason instanceof Error &&
          reason.name === "CasePassportNotFoundError",
      });
    } finally {
      setSubmittingHospitalId(null);
    }
  };
  const priceLockPanelRef = useRef<HTMLElement | null>(null);
  const lockDialogRef = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = lockDialogRef.current;
    if (!dialog) return;
    if (showLockConfirmation && !dialog.open) dialog.showModal();
    if (!showLockConfirmation && dialog.open) dialog.close();
  }, [showLockConfirmation]);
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

      <p className="lb-price-disclaimer">
        Indicative Price – Subject to Hospital Confirmation · $450 USD patient
        platform fee · $0 hospital commission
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
          <span>India city</span>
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
      </div>

      <div className="lb-hospital-list">
        {hospitals.map((hospital) => {
          const quote = latestQuoteFor(quotes, hospital.id);
          const hasConfirmedQuote =
            quote &&
            ["CONFIRMED", "PRICE_LOCKED"].includes(quote.status) &&
            quote.hospital_amount_inr !== null &&
            quote.hospital_amount_usd !== null;
          return (
            <article className="lb-hospital-row" key={hospital.id}>
              <div className="lb-hospital-identity">
                <div>
                  <label className="lb-compare-toggle">
                    <input
                      type="checkbox"
                      checked={comparisonIndiaIds.includes(hospital.id)}
                      disabled={!originSelectionComplete}
                      onChange={() => toggleIndiaComparison(hospital.id)}
                    />
                    <span>Select to compare</span>
                  </label>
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
                    {quote.status === "CONFIRMED" &&
                      !quote.surgeon_reviewed && (
                        <span className="lb-price-lock-note">
                          Awaiting clinician sign-off
                        </span>
                      )}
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
                ) : (
                  <>
                    <strong>Request a Quote</strong>
                    <span>
                      {quote
                        ? statusLabel(quote)
                        : "No verified hospital-specific price published"}
                    </span>
                  </>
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

      <section
        className="lb-international-comparison"
        aria-labelledby="international-comparison-heading"
      >
        <div className="lb-international-heading">
          <div>
            <p>International comparison</p>
            <h2 id="international-comparison-heading">
              Compare hospitals step by step
            </h2>
            <span>
              Select a hospital in your home country and one or more hospitals
              in India. The Case Passport treatment is used for both.
            </span>
          </div>
          <p>
            No hospital-specific price is estimated without a verifiable
            source or a hospital-confirmed quote.
          </p>
        </div>

        <section
          className={`lb-comparison-step${originSelectionComplete ? " is-complete" : ""}`}
          aria-labelledby="comparison-home-heading"
        >
          <div className="lb-comparison-step-heading">
            <span>01</span>
            <div>
              <h3 id="comparison-home-heading">
                Choose Your Home Country &amp; Hospital
              </h3>
              <p>Select the country, city, and hospital to compare against India.</p>
            </div>
            {originSelectionComplete && <strong>Selected</strong>}
          </div>
        <div className="lb-international-controls">
          <label>
            <span>Patient&apos;s country</span>
            <select
              value={originCountryId}
              onChange={(event) => {
                const nextCountry = ORIGIN_COUNTRIES.find(
                  (country) => country.id === event.target.value
                );
                if (!nextCountry) return;
                setOriginCountryId(nextCountry.id);
                setOriginCity("");
                setOriginHospitalId("");
                setComparisonShown(false);
              }}
            >
              {ORIGIN_COUNTRIES.map((country) => (
                <option key={country.id} value={country.id}>
                  {country.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>City</span>
            <select
              value={originCity}
              disabled={availableOriginCities.length === 0}
              onChange={(event) => {
                const nextCity = event.target.value;
                setOriginCity(nextCity);
                setOriginHospitalId("");
                setComparisonShown(false);
              }}
            >
              <option value="">Select a city</option>
              {availableOriginCities.map((cityName) => (
                <option key={cityName} value={cityName}>
                  {cityName}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Hospital</span>
            <select
              value={selectedOriginHospital?.id ?? ""}
              disabled={!originCity || originHospitals.length === 0}
              onChange={(event) => {
                setOriginHospitalId(event.target.value);
                setComparisonShown(false);
              }}
            >
              <option value="">Select a hospital</option>
              {originHospitals.map((hospital) => (
                <option key={hospital.id} value={hospital.id}>
                  {hospital.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        </section>

        <section
          className={`lb-comparison-step${indiaSelectionComplete ? " is-complete" : ""}`}
          aria-labelledby="comparison-india-heading"
        >
          <div className="lb-comparison-step-heading">
            <span>02</span>
            <div>
              <h3 id="comparison-india-heading">Choose an Indian Hospital</h3>
              <p>
                Use the India city filter and select one or more hospitals in
                the directory above. Selections stay checked when you change
                cities.
              </p>
            </div>
            {indiaSelectionComplete && (
              <strong>
                {comparisonIndiaIds.length} selected
              </strong>
            )}
          </div>
          <p className="lb-comparison-step-note">
            {city === "All cities"
              ? "Choose an India city above, then select hospitals in the directory."
              : `${city} selected · ${comparisonIndiaIds.length} hospital${comparisonIndiaIds.length === 1 ? "" : "s"} selected for comparison.`}
          </p>
        </section>

        <section
          className={`lb-comparison-step${comparisonShown ? " is-complete" : ""}`}
          aria-labelledby="comparison-results-heading"
        >
          <div className="lb-comparison-step-heading">
            <span>03</span>
            <div>
              <h3 id="comparison-results-heading">Compare Treatment Costs</h3>
              <p>
                Compare {medicalCase.target_procedure} using verified prices
                where available.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="lb-compare-hospitals-button"
            disabled={!comparisonReady}
            onClick={() => setComparisonShown(true)}
          >
            Compare Hospitals
          </button>
          {!comparisonReady && (
            <p className="lb-comparison-step-note">
              Complete the home hospital and India hospital selections before
              comparing.
            </p>
          )}
        </section>

        {comparisonShown && comparisonReady && (
          <>
          <div className="lb-comparison-cards">
          {selectedOriginHospital ? (
            <article className="lb-comparison-card">
              <div className="lb-comparison-card-heading">
                <span>{originCountry.name} · {originCountry.currency}</span>
                <h3>{selectedOriginHospital.name}</h3>
                <p>{selectedOriginHospital.city}</p>
              </div>
              <div className="lb-comparison-card-price">
                <span>Hospital price</span>
                <strong>Request a Quote</strong>
                <p>
                  No reliable public price for this hospital and treatment is
                  available in the directory.
                </p>
              </div>
              <a
                className="lb-comparison-contact"
                href={selectedOriginHospital.contactUrl}
                target="_blank"
                rel="noreferrer"
              >
                Request a Quote <ArrowUpRight aria-hidden="true" />
              </a>
              <a
                className="lb-comparison-official-link"
                href={selectedOriginHospital.officialUrl}
                target="_blank"
                rel="noreferrer"
              >
                Hospital website <ArrowUpRight aria-hidden="true" />
              </a>
              <small>
                Opens the hospital&apos;s website; no request is submitted to the
                hospital by LuminBridge.
              </small>
            </article>
          ) : (
            <article className="lb-comparison-card lb-comparison-empty">
              <h3>No matching hospital listed</h3>
              <p>
                Try another city or contact a hospital directly to confirm
                treatment availability.
              </p>
            </article>
          )}

          {selectedIndiaComparisonHospitals.map((hospital) => {
            const quote = latestQuoteFor(quotes, hospital.id);
            const hasConfirmedPrice =
              quote?.requested_procedure === medicalCase.target_procedure &&
              ["CONFIRMED", "PRICE_LOCKED"].includes(quote.status) &&
              quote.hospital_amount_inr !== null &&
              quote.hospital_amount_usd !== null;
            const totalInr = hasConfirmedPrice
              ? quoteTotal(quote, "INR")
              : null;
            const totalUsd = hasConfirmedPrice
              ? quoteTotal(quote, "USD")
              : null;
            const convertedTotal =
              hasConfirmedPrice && originCurrencyRate !== null && totalInr !== null
                ? totalInr * originCurrencyRate
                : null;
            const canRequest =
              !quote ||
              quote.status === "DECLINED" ||
              quote.status === "EXPIRED";

            return (
              <article className="lb-comparison-card" key={hospital.id}>
                <div className="lb-comparison-card-heading">
                  <span>India · INR</span>
                  <h3>{hospital.name}</h3>
                  <p>{hospital.locality} · {hospital.city}</p>
                </div>
                <div className="lb-comparison-card-price">
                  <span>Hospital price</span>
                  {hasConfirmedPrice ? (
                    <>
                      <strong>{formatCurrency(totalInr!, "INR")}</strong>
                      <p>
                        Confirmed quote: {formatCurrency(totalUsd!, "USD")}
                      </p>
                      {originCountry.currency !== "USD" &&
                        convertedTotal !== null && (
                          <p>
                            Approx. {formatCurrency(
                              convertedTotal,
                              originCountry.currency
                            )}{" "}
                            in {originCountry.currency}
                          </p>
                        )}
                      {originCountry.currency === "USD" && (
                        <p>USD amount supplied with the confirmed quote.</p>
                      )}
                    </>
                  ) : (
                    <>
                      <strong>Request a Quote</strong>
                      <p>
                        {quote
                          ? statusLabel(quote)
                          : "No verified hospital-specific price available here"}
                      </p>
                    </>
                  )}
                </div>
                <a
                  className="lb-comparison-official-link"
                  href={hospital.officialUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Hospital website <ArrowUpRight aria-hidden="true" />
                </a>
                {canRequest ? (
                  <button
                    type="button"
                    className="lb-request-quote-button lb-comparison-request-button"
                    disabled={busy || submittingHospitalId !== null}
                    onClick={() => void requestHospitalQuote(hospital.id)}
                  >
                    {submittingHospitalId === hospital.id
                      ? "Sending Request..."
                      : "Request a Quote from This Hospital"}
                  </button>
                ) : (
                  <p className="lb-comparison-quote-status" role="status">
                    {statusLabel(quote)}
                  </p>
                )}
                {quoteSuccess?.hospitalId === hospital.id && (
                  <p className="lb-quote-success" role="status">
                    Quote Requested · Awaiting Hospital Confirmation
                  </p>
                )}
                {quote?.status === "CONFIRMED" && hasConfirmedPrice && (
                  <button
                    type="button"
                    className="lb-price-lock-button lb-comparison-lock-button"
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
                    Lock Price
                  </button>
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
                <small>
                  {hasConfirmedPrice
                    ? "Confirmed by the hospital. Check inclusions, exclusions, and validity."
                    : `The request uses your Case Passport treatment: ${medicalCase.target_procedure}.`}
                </small>
              </article>
            );
          })}
          {selectedIndiaComparisonHospitals.length === 0 && (
            <article className="lb-comparison-card lb-comparison-empty">
              <h3>Select India hospitals to compare</h3>
              <p>
                Select one or more hospitals in the India hospital list above.
              </p>
            </article>
          )}
        </div>

        <div className="lb-comparison-summary">
          <div>
            <strong>Potential savings</strong>
            <p>
              {selectedIndiaComparisonHospitals.some((hospital) => {
                const quote = latestQuoteFor(quotes, hospital.id);
                return (
                  quote?.requested_procedure === medicalCase.target_procedure &&
                  ["CONFIRMED", "PRICE_LOCKED"].includes(quote.status) &&
                  quote.hospital_amount_inr !== null
                );
              })
                ? `A verified ${originCountry.name} hospital price is still needed for a comparable savings estimate.`
                : "Not available until comparable prices are confirmed by the origin-country hospital and an India hospital."}
            </p>
          </div>
          <div className="lb-fx-reference">
            <strong>Currency conversion</strong>
            {exchangeRateLoading ? (
              <p role="status">Loading current reference rates…</p>
            ) : exchangeRateError ? (
              <p role="alert">{exchangeRateError}</p>
            ) : originCurrencyRate !== null ? (
              <>
                <p>
                  1 INR = {originCurrencyRate.toLocaleString("en", {
                    maximumSignificantDigits: 6,
                  })}{" "}
                  {originCountry.currency}
                  {exchangeRateUpdatedAt
                    ? ` · Updated ${new Date(exchangeRateUpdatedAt).toLocaleDateString()}`
                    : ""}
                </p>
                <a
                  href="https://www.exchangerate-api.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  ExchangeRate-API reference rate
                </a>
                <small>
                  Conversion is for comparison only; provider fees and the
                  hospital&apos;s settlement rate may differ.
                </small>
              </>
            ) : (
              <p>Reference rate is unavailable for {originCountry.currency}.</p>
            )}
          </div>
        </div>
          </>
        )}
      </section>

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
