"use client";

import { ArrowRight, CircleCheck, MapPin, Phone, ShieldCheck, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { ActionLink } from "../../components/ui/ActionLink";
import { LoadingState } from "../../components/ui/LoadingState";
import { ROUTES } from "../../config/routes";
import type { BeneficiaryRegistrationData } from "../../types/beneficiary-registration";
import { registerBeneficiary } from "./registration-api";
import {
  AREA_LIMIT,
  countAreaCharacters,
  countFamilyNameCharacters,
  FAMILY_NAME_LIMIT,
  type RegistrationFields,
  validateRegistration,
} from "./registration-validation";

const areas = ["Beirut", "Tripoli", "Saida", "Tyre", "Zahle", "Baalbek"];
const fieldNames = ["family_name", "area", "phone"] as const;
const emptyFields: RegistrationFields = { family_name: "", area: "", phone: "" };
const steps = ["Household details", "Check duplicates", "Confirm & register"] as const;
const stepDescriptions = [
  "Enter the household's basic information.",
  "Review how possible matches are handled before confirming the household details.",
  "Review the details and register the household.",
];
const nextSteps = [
  "AidLedger checks for similar households at registration.",
  "A coordinator reviews any possible matches.",
  "A saved household receives a unique QR token.",
];
const focusClass =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#285b60]";
const inputClass = `min-h-11 w-full rounded-lg border border-[#dedbd4] bg-white py-2 pr-3 pl-10 text-base text-[#152429] placeholder:text-[#50646e] aria-invalid:border-[#9b3425] ${focusClass}`;
const helpClass = "text-xs leading-snug text-[#50646e]";
const labelClass = "text-sm font-semibold text-[#111f24]";
const inputIconClass =
  "pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#5d6e73]";
const nextButtonClass = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#e6694d] px-4 text-sm font-semibold text-[#221915] transition-colors hover:bg-[#f2755c] disabled:opacity-70 ${focusClass}`;

type RegistrationState =
  | { status: "idle" | "pending" }
  | { status: "error"; message: string; outcome: "rejected" | "unknown" }
  | { status: "saved"; data: BeneficiaryRegistrationData };

export function BeneficiaryRegistrationForm() {
  const [fields, setFields] = useState(emptyFields);
  const [consentReceived, setConsentReceived] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [registration, setRegistration] = useState<RegistrationState>({ status: "idle" });
  const submissionLocked = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const receiptRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const pending = registration.status === "pending";
  const outcomeUnknown = registration.status === "error" && registration.outcome === "unknown";
  const receipt = registration.status === "saved" ? registration.data : null;
  const validation = showValidation ? validateRegistration(fields) : undefined;
  const errors = validation?.valid === false ? validation.errors : {};

  useEffect(() => {
    if (previousStep.current !== step) headingRef.current?.focus();
    previousStep.current = step;
  }, [step]);

  useEffect(() => {
    if (receipt) receiptRef.current?.focus();
  }, [receipt]);

  function setFieldValidity(field: keyof RegistrationFields, value: string, message?: string) {
    const input = formRef.current?.elements.namedItem(field);
    if (input instanceof HTMLInputElement) {
      // Leave empty required fields to the browser's localized default message.
      input.setCustomValidity(value === "" ? "" : (message ?? ""));
    }
  }

  function updateField(field: keyof RegistrationFields, value: string) {
    const nextFields = { ...fields, [field]: value };
    // The existing limits count Unicode characters after applying whitespace rules.
    const result = validateRegistration(nextFields);
    setFieldValidity(field, value, result.valid ? undefined : result.errors[field]);
    setFields(nextFields);
  }

  function previewRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    const submittedFields = {
      family_name: String(formData.get("family_name") ?? ""),
      area: String(formData.get("area") ?? ""),
      phone: String(formData.get("phone") ?? ""),
    };
    const result = validateRegistration(submittedFields);

    const submittedConsent = formData.has("consentReceived");
    if (!result.valid || !submittedConsent) {
      for (const field of fieldNames) {
        setFieldValidity(
          field,
          submittedFields[field],
          result.valid ? undefined : result.errors[field],
        );
      }
      setFields(submittedFields);
      setConsentReceived(submittedConsent);
      setShowValidation(true);
      formRef.current?.reportValidity();
      return;
    }

    setShowValidation(false);
    setFields(submittedFields);
    setConsentReceived(submittedConsent);
    setStep(1);
  }

  async function submitRegistration() {
    if (submissionLocked.current) return;

    const result = validateRegistration(fields);
    if (!result.valid || !consentReceived) {
      setRegistration({ status: "idle" });
      setShowValidation(true);
      setStep(0);
      return;
    }

    submissionLocked.current = true;
    setRegistration({ status: "pending" });
    const response = await registerBeneficiary(result.payload);
    if (response.success) {
      setRegistration({ status: "saved", data: response.data });
    } else {
      // Without persisted idempotency, an unknown outcome must be reconciled before resubmitting.
      submissionLocked.current = response.outcome === "unknown";
      setRegistration({ status: "error", message: response.error, outcome: response.outcome });
    }
  }

  function startAnotherRegistration() {
    submissionLocked.current = false;
    setFields(emptyFields);
    setConsentReceived(false);
    setShowValidation(false);
    setRegistration({ status: "idle" });
    setStep(0);
  }

  return (
    <>
      <nav aria-label="Registration steps" className="relative mb-5">
        <div
          aria-hidden="true"
          className="absolute top-4 right-[16.67%] left-[16.67%] h-px bg-[#d9cfc4]"
        />
        <ol className="relative grid grid-cols-3 gap-1.5 text-center">
          {steps.map((label, index) => (
            <li
              key={label}
              aria-current={index === step ? "step" : undefined}
              className="flex flex-col items-center gap-1.5 text-xs font-medium text-[#465b5d]"
            >
              <span
                aria-hidden="true"
                className={`grid size-8 place-items-center rounded-full border text-sm ${index === step ? "border-[#e6694d] bg-[#e6694d] font-bold text-[#221915]" : "border-[#8b9897] bg-[#faf5eb] text-[#285b60]"}`}
              >
                {index + 1}
              </span>
              <span className={index === step ? "font-semibold text-[#8e3b2c]" : undefined}>
                {label}
              </span>
            </li>
          ))}
        </ol>
      </nav>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="household-heading"
          className="min-w-0 rounded-2xl border border-[#e9e0d7] bg-[#fffdfb] shadow-[0_4px_12px_rgba(62,45,24,0.07)]"
        >
          <header className="px-5 pt-5 sm:px-6">
            <h2
              id="household-heading"
              ref={headingRef}
              tabIndex={-1}
              className="text-xl font-bold tracking-tight text-[#18292d]"
            >
              {steps[step]}
            </h2>
            <p className={`mt-1 ${helpClass}`}>{stepDescriptions[step]}</p>
          </header>

          {step === 0 ? (
            <form
              ref={formRef}
              method="post"
              onSubmit={previewRegistration}
              onInvalid={() => setShowValidation(true)}
            >
              <fieldset className="min-w-0 space-y-4 px-5 pt-4 pb-5 sm:px-6">
                <legend className="sr-only">Household details</legend>
                <div className="space-y-2 pb-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <label htmlFor="family_name" className={labelClass}>
                      Family name{" "}
                      <span aria-hidden="true" className="text-[#ae4937]">
                        *
                      </span>
                    </label>
                    <span id="family_name-count" className="text-sm tabular-nums text-[#50646e]">
                      {countFamilyNameCharacters(fields.family_name)}/{FAMILY_NAME_LIMIT}
                    </span>
                  </div>
                  <div className="relative">
                    <UsersRound aria-hidden="true" className={inputIconClass} />
                    <input
                      id="family_name"
                      name="family_name"
                      autoComplete="family-name"
                      placeholder="e.g. Haddad"
                      required
                      minLength={2}
                      value={fields.family_name}
                      onChange={(event) => updateField("family_name", event.target.value)}
                      aria-invalid={errors.family_name ? true : undefined}
                      aria-describedby="family_name-help family_name-count"
                      className={inputClass}
                    />
                  </div>
                  <p id="family_name-help" className={helpClass}>
                    As written on the household’s ID documents. Include prefixes like Al-, El- or
                    Abou.
                  </p>
                </div>

                <div className="space-y-2 pb-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <label htmlFor="area" className={labelClass}>
                      Area{" "}
                      <span aria-hidden="true" className="text-[#ae4937]">
                        *
                      </span>
                    </label>
                    <span id="area-count" className="text-sm tabular-nums text-[#50646e]">
                      {countAreaCharacters(fields.area)}/{AREA_LIMIT}
                    </span>
                  </div>
                  <div className="relative">
                    <MapPin aria-hidden="true" className={inputIconClass} />
                    <input
                      id="area"
                      name="area"
                      placeholder="e.g. Tripoli"
                      required
                      value={fields.area}
                      onChange={(event) => updateField("area", event.target.value)}
                      aria-invalid={errors.area ? true : undefined}
                      aria-describedby="area-help area-count"
                      className={inputClass}
                    />
                  </div>
                  <div role="group" aria-label="Area suggestions" className="flex flex-wrap gap-2">
                    {areas.map((area) => (
                      <button
                        key={area}
                        type="button"
                        aria-pressed={fields.area === area}
                        onClick={() => updateField("area", area)}
                        className={`min-h-7 rounded-full border border-[#e5ddd0] bg-[#f8f3e9] px-3 py-0.5 text-sm text-[#50646e] hover:bg-[#efe7d9] aria-pressed:border-[#285b60] aria-pressed:bg-[#285b60] aria-pressed:text-white ${focusClass}`}
                      >
                        {area}
                      </button>
                    ))}
                  </div>
                  <p id="area-help" className={helpClass}>
                    City or district where the household currently lives.
                  </p>
                </div>

                <div className="space-y-2 pb-2">
                  <label htmlFor="phone" className={`block ${labelClass}`}>
                    Phone number{" "}
                    <span className="text-sm font-normal text-[#50646e]">(optional)</span>
                  </label>
                  <div className="relative">
                    <Phone aria-hidden="true" className={inputIconClass} />
                    <input
                      id="phone"
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      placeholder="+961 70 123 456"
                      value={fields.phone}
                      onChange={(event) => updateField("phone", event.target.value)}
                      aria-invalid={errors.phone ? true : undefined}
                      aria-describedby="phone-help"
                      className={inputClass}
                    />
                  </div>
                  <p id="phone-help" className={helpClass}>
                    Optional. Lebanese mobile numbers like +961 3 123 456 help us reach the family
                    about pickups.
                  </p>
                </div>

                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e9e1d5] p-4">
                  <input
                    type="checkbox"
                    name="consentReceived"
                    required
                    checked={consentReceived}
                    onChange={(event) => setConsentReceived(event.target.checked)}
                    aria-labelledby="consent-label"
                    aria-invalid={showValidation && !consentReceived ? true : undefined}
                    aria-describedby="consent-description"
                    className={`mt-0.5 size-4 shrink-0 accent-[#285b60] ${focusClass}`}
                  />
                  <span>
                    <span id="consent-label" className="block text-sm font-semibold">
                      Data consent received{" "}
                      <span aria-hidden="true" className="text-[#ae4937]">
                        *
                      </span>
                    </span>
                    <span
                      id="consent-description"
                      className="mt-1 block text-xs leading-relaxed text-[#455b59]"
                    >
                      The family has agreed to their information being securely stored for aid
                      delivery.
                    </span>
                  </span>
                </label>
              </fieldset>

              <div className="flex justify-end px-5 pb-5 sm:px-6">
                <button type="submit" className={nextButtonClass}>
                  Preview duplicate check
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </button>
              </div>
            </form>
          ) : receipt ? (
            <div className="px-5 pt-4 pb-5 sm:px-6">
              <div
                role="status"
                aria-label="Registration result"
                className="rounded-xl border border-[#b8d9bf] bg-[#f0f8f1] p-4 text-sm text-[#205c36]"
              >
                <h3
                  ref={receiptRef}
                  tabIndex={-1}
                  className="flex items-center gap-2 font-semibold"
                >
                  <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-[#24804b]" />
                  Household registered
                </h3>
                <p className="mt-1">{receipt.family_name} was saved successfully.</p>
                <dl className="mt-3 grid gap-2">
                  <div>
                    <dt className="font-semibold">Household ID</dt>
                    <dd>
                      <code className="break-all">{receipt.id}</code>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">QR token</dt>
                    <dd>
                      <code className="break-all">{receipt.qr_token}</code>
                    </dd>
                  </div>
                </dl>
                {receipt.possible_duplicates.length > 0 && (
                  <p className="mt-3 rounded-lg border border-[#e9d1a4] bg-[#faf2df] p-3 text-[#6e4b23]">
                    Possible duplicate matches ({receipt.possible_duplicates.length}). Pending
                    coordinator review.
                  </p>
                )}
              </div>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <ActionLink href={ROUTES.beneficiaries} variant="secondary">
                  View beneficiaries
                </ActionLink>
                <button
                  type="button"
                  onClick={startAnotherRegistration}
                  className={nextButtonClass}
                >
                  Register another household
                </button>
              </div>
            </div>
          ) : (
            <div className="px-5 pt-4 pb-5 sm:px-6">
              {step === 1 ? (
                <p className="rounded-xl border border-[#e3e9e0] bg-[#f3f5ee] p-4 text-sm text-[#285b60]">
                  Possible duplicates are checked when you register. Any matches will be flagged for
                  coordinator review.
                </p>
              ) : (
                <dl className="grid gap-3 rounded-xl border border-[#e9e0d7] bg-[#faf5eb] p-4 text-sm">
                  <div>
                    <dt className="font-semibold text-[#18292d]">Family name</dt>
                    <dd className="break-words">{fields.family_name.trim()}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[#18292d]">Area</dt>
                    <dd className="break-words">{fields.area.trim()}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[#18292d]">Phone number</dt>
                    <dd className="break-words">{fields.phone.trim() || "Not provided"}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[#18292d]">Data consent</dt>
                    <dd>Confirmed</dd>
                  </div>
                </dl>
              )}
              <div className="mt-4 flex flex-wrap justify-between gap-2">
                <button
                  type="button"
                  disabled={pending || outcomeUnknown}
                  onClick={() => {
                    setRegistration({ status: "idle" });
                    setStep(step === 2 ? 1 : 0);
                  }}
                  className={`min-h-11 rounded-lg border border-[#dedbd4] px-4 text-sm font-semibold text-[#285b60] hover:bg-[#faf5eb] disabled:opacity-70 ${focusClass}`}
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={pending || outcomeUnknown}
                  onClick={step === 1 ? () => setStep(2) : submitRegistration}
                  className={nextButtonClass}
                >
                  {step === 1
                    ? "Continue to confirmation"
                    : pending
                      ? "Registering…"
                      : "Register household"}
                  {!pending && <ArrowRight aria-hidden="true" className="size-4 shrink-0" />}
                </button>
              </div>
            </div>
          )}

          {pending && <LoadingState />}
          <div role="alert">
            {registration.status === "error" && (
              <p className="bg-[#fff0e9] px-5 py-4 text-sm text-[#9b3425]">
                {registration.message} Your entries are still in this form.
              </p>
            )}
          </div>
          {outcomeUnknown && (
            <div className="px-5 pb-5 sm:px-6">
              <ActionLink href={ROUTES.beneficiaries} variant="secondary">
                Check beneficiaries
              </ActionLink>
            </div>
          )}
        </section>

        <aside
          aria-labelledby="registration-next"
          className="rounded-2xl border border-[#e1e4dc] bg-[#f4f4ec] p-5 text-sm text-[#354a4b]"
        >
          <h2 id="registration-next" className="flex items-center gap-2 font-bold text-[#18292d]">
            <ShieldCheck aria-hidden="true" className="size-6 shrink-0 text-[#285b60]" />
            What happens next?
          </h2>
          <ol className="mt-4 space-y-4">
            {nextSteps.map((description, index) => (
              <li key={description} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className="grid size-6 shrink-0 place-items-center rounded-full bg-[#f9d9cc] text-xs font-semibold text-[#783626]"
                >
                  {index + 1}
                </span>
                <span>{description}</span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </>
  );
}
