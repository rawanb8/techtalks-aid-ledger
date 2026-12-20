"use client";

import { PickupQrCard } from "../pickups/PickupQrCard";

import { ArrowRight, CircleCheck, MapPin, Phone, ShieldCheck, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { LoadingState } from "../../components/ui/LoadingState";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useRegistrationRecovery } from "./use-registration-recovery";
import { BeneficiaryDirectoryLink } from "./BeneficiaryDirectoryLink";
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

export function BeneficiaryRegistrationForm({ userId }: { userId?: string } = {}) {
  const [sessionUser, setSessionUser] = useState<string | null>();
  const [recoveryRevision, setRecoveryRevision] = useState(0);
  useEffect(() => {
    let active = true;
    // Navigation-cache restoration must discard stale form/QR data from the previous visit.
    queueMicrotask(() => {
      if (active) setRecoveryRevision((revision) => revision + 1);
    });
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === `aidledger:registration:pending:${userId}`) {
        setRecoveryRevision((revision) => revision + 1);
      }
    };
    window.addEventListener("storage", changed);
    return () => {
      active = false;
      window.removeEventListener("storage", changed);
    };
  }, [userId]);
  useEffect(() => {
    try {
      const { data } = getSupabaseBrowserClient().auth.onAuthStateChange((_event, session) => {
        setSessionUser(session?.user.id ?? null);
      });
      return () => data.subscription.unsubscribe();
    } catch {
      queueMicrotask(() => setSessionUser(null));
    }
  }, []);
  if (sessionUser === undefined) return <LoadingState />;
  if (!userId || sessionUser !== userId)
    return (
      <Alert tone="warning" title="Registration session unavailable">
        Sign in as the original staff member to recover an interrupted registration. Its recovery
        key is kept for that account.
      </Alert>
    );
  return <RegistrationForm key={`${userId}:${recoveryRevision}`} userId={userId} />;
}

function RegistrationForm({ userId }: { userId: string }) {
  const [fields, setFields] = useState(emptyFields);
  const [consentReceived, setConsentReceived] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const recovery = useRegistrationRecovery(userId);
  const registration = recovery.state;
  const [cancelConfirmation, setCancelConfirmation] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const receiptRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const pending = registration.status === "pending";
  const outcomeUnknown = registration.status === "unresolved";
  const receipt = registration.status === "saved" ? registration.data : null;
  const activeStep = receipt ? 2 : step;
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
    const result = validateRegistration(fields);
    if (!result.valid || !consentReceived) {
      setShowValidation(true);
      setStep(0);
      return;
    }
    await recovery.submit(result.payload);
  }

  async function startAnotherRegistration() {
    if (!(await recovery.startAnother())) return;
    setFields(emptyFields);
    setConsentReceived(false);
    setShowValidation(false);
    setStep(0);
  }

  if (registration.status === "checking") return <LoadingState />;
  if (registration.status === "cancelled")
    return (
      <Alert tone="success" title="Interrupted registration cancelled">
        <p>
          The server has blocked this request key from creating a household. You can start a fresh
          registration.
        </p>
        <Button className="mt-3" onClick={() => void startAnotherRegistration()}>
          Start a new registration
        </Button>
      </Alert>
    );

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
              aria-current={index === activeStep ? "step" : undefined}
              className="flex flex-col items-center gap-1.5 text-xs font-medium text-[#465b5d]"
            >
              <span
                aria-hidden="true"
                className={`grid size-8 place-items-center rounded-full border text-sm ${index === activeStep ? "border-[#e6694d] bg-[#e6694d] font-bold text-[#221915]" : "border-[#8b9897] bg-[#faf5eb] text-[#285b60]"}`}
              >
                {index + 1}
              </span>
              <span className={index === activeStep ? "font-semibold text-[#8e3b2c]" : undefined}>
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
              {steps[activeStep]}
            </h2>
            <p className={`mt-1 ${helpClass}`}>{stepDescriptions[activeStep]}</p>
          </header>

          {pending && <LoadingState />}
          {(registration.status === "blocked" || registration.status === "error") && (
            <div className="space-y-3 px-5 py-4 sm:px-6">
              <Alert
                tone="warning"
                title={
                  registration.status === "blocked"
                    ? "Registration storage needs attention"
                    : "Registration needs attention"
                }
              >
                {registration.message}
              </Alert>
              <Button variant="secondary" onClick={recovery.restore}>
                Check recovery storage again
              </Button>
            </div>
          )}
          {registration.status === "ready" && recovery.receiptAvailable && (
            <div className="px-5 py-3 sm:px-6">
              <Button variant="secondary" onClick={() => void recovery.checkSaved()}>
                View last registration receipt
              </Button>
            </div>
          )}
          {registration.status === "saved" && registration.cleanupMessage && (
            <Alert tone="warning">{registration.cleanupMessage}</Alert>
          )}
          {outcomeUnknown && (
            <div className="space-y-3 px-5 pb-5 sm:px-6">
              <Alert tone="warning" title="Registration outcome unresolved">
                {registration.message}
              </Alert>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void recovery.check()}>
                  Check registration status
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    recovery.restore();
                    setStep(0);
                  }}
                >
                  Re-enter original details
                </Button>
                <BeneficiaryDirectoryLink search={fields.family_name}>
                  Check beneficiaries
                </BeneficiaryDirectoryLink>
              </div>
              <p className={helpClass}>
                Resolve this request through its protected receipt or server cancellation.
                Re-entering details reuses the original key.
              </p>
              {cancelConfirmation ? (
                <div
                  role="group"
                  aria-label="Confirm interrupted registration cancellation"
                  className="space-y-3 rounded-xl border border-[#e9e0d7] p-3"
                >
                  <p>
                    Cancel this interrupted request? The server will return its receipt if
                    registration already completed. Otherwise it will permanently block this key,
                    including delayed submissions. Existing households and QR cards are preserved.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => {
                        setCancelConfirmation(false);
                        void recovery.cancel();
                      }}
                    >
                      Confirm cancellation
                    </Button>
                    <Button variant="secondary" onClick={() => setCancelConfirmation(false)}>
                      Keep interrupted registration
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="secondary" onClick={() => setCancelConfirmation(true)}>
                  Cancel interrupted registration
                </Button>
              )}
              <details className="rounded-xl border border-[#e9e0d7] p-3 text-sm">
                <summary className="min-h-11 cursor-pointer font-semibold">
                  Get recovery help — original details forgotten
                </summary>
                <p className="mt-2">
                  Check registration status again when connected. A committed receipt can be
                  recovered using this reference alone.
                </p>
                <p className="mt-2">
                  If you have forgotten the details, choose Cancel interrupted registration. The
                  server will recover a committed receipt or permanently cancel the request. A
                  connection failure keeps the key available for status lookup or another
                  cancellation attempt. Share these references with a coordinator if the service
                  remains unavailable.
                </p>
                <p className="mt-2 font-semibold">Request reference</p>
                <code className="block break-all select-text">{registration.reference}</code>
                <p className="mt-2 font-semibold">Staff account reference</p>
                <code className="block break-all select-text">{userId}</code>
              </details>
            </div>
          )}

          {step === 0 && !receipt ? (
            <form
              ref={formRef}
              method="post"
              onSubmit={previewRegistration}
              onInvalid={() => setShowValidation(true)}
            >
              <fieldset disabled={pending} className="min-w-0 space-y-4 px-5 pt-4 pb-5 sm:px-6">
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
                      Confirm that the family agreed to this registration for aid delivery. Use
                      fictional household details for this demo.
                    </span>
                  </span>
                </label>
              </fieldset>

              <div className="flex justify-end px-5 pb-5 sm:px-6">
                <button type="submit" disabled={pending} className={nextButtonClass}>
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
                </dl>
                <PickupQrCard token={receipt.qr_token} />
                {receipt.possible_duplicates.length > 0 && (
                  <p className="mt-3 rounded-lg border border-[#e9d1a4] bg-[#faf2df] p-3 text-[#6e4b23]">
                    Possible duplicate matches ({receipt.possible_duplicates.length}). Pending
                    coordinator review.
                  </p>
                )}
              </div>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <BeneficiaryDirectoryLink search={receipt.id}>
                  View beneficiaries
                </BeneficiaryDirectoryLink>
                <button
                  type="button"
                  onClick={() => void startAnotherRegistration()}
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
                  disabled={pending}
                  onClick={() => {
                    setStep(step === 2 ? 1 : 0);
                  }}
                  className={`min-h-11 rounded-lg border border-[#dedbd4] px-4 text-sm font-semibold text-[#285b60] hover:bg-[#faf5eb] disabled:opacity-70 ${focusClass}`}
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={step === 1 ? () => setStep(2) : submitRegistration}
                  className={nextButtonClass}
                >
                  {step === 1
                    ? "Continue to confirmation"
                    : pending
                      ? "Registering…"
                      : outcomeUnknown
                        ? "Retry original registration"
                        : "Register household"}
                  {!pending && <ArrowRight aria-hidden="true" className="size-4 shrink-0" />}
                </button>
              </div>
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
