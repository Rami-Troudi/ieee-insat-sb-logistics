import { useEffect, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { AlertCircle, ShieldCheck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PasswordInput } from "@/components/shared/PasswordInput";
import { Input } from "@/components/ui/input";
import { clearDraft, readDraft, saveDraft } from "@/lib/account-draft";
import { api, post } from "@/lib/api";
import { cn } from "@/lib/utils";
import { isPhoneNumber } from "@/shared/contracts";

/** Accounts made here are always borrowers. The administrator creates the Board's accounts. */
export type AuthMode = "SIGN_IN" | "CREATE" | "STAFF";
export type SignedIn = { name: string; created: boolean };
type Step = "START" | "CODE" | "PROFILE";
type SignInResult = {
  codeRequired?: boolean;
  profileRequired?: boolean;
  created?: boolean;
  user?: { name: string };
};

export interface BorrowerAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (result: SignedIn) => void;
  initialMode: AuthMode;
  title: string;
}

const EMAIL_KEY = "sb_borrower_email";

function Field({
  label,
  id,
  error,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string; error?: string }) {
  const Control = props.type === "password" ? PasswordInput : Input;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold text-foreground">
        {label}
      </label>
      <Control
        id={id}
        required
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function FormError({ children }: { children: string }) {
  if (!children) return null;
  return (
    <p
      role="alert"
      className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
    >
      <AlertCircle className="h-4 w-4 shrink-0" />
      {children}
    </p>
  );
}

const RESEND_AFTER = 30;

function useCountdown() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!seconds) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);
  return [seconds, setSeconds] as const;
}

/** The emailed code, for borrowers and for staff. */
function CodeStep({
  id,
  code,
  onCode,
  onComplete,
  busy,
  back,
  onBack,
  resendIn,
  onResend,
}: {
  id: string;
  code: string;
  onCode: (code: string) => void;
  onComplete: (code: string) => void;
  busy: boolean;
  back: string;
  onBack: () => void;
  resendIn: number;
  onResend: () => void;
}) {
  return (
    <>
      <Field
        label="Sign-in code"
        id={id}
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        title="6 digits"
        maxLength={6}
        value={code}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "");
          onCode(digits);
          // The last digit sends it: one tap less, also when the phone fills the code in.
          if (digits.length === 6) onComplete(digits);
        }}
        className="h-14 text-center font-mono text-2xl tracking-[0.4em]"
      />
      <div className="flex justify-between">
        <button
          type="button"
          disabled={busy}
          onClick={onBack}
          className="min-h-11 text-sm font-semibold text-primary hover:underline"
        >
          {back}
        </button>
        <button
          type="button"
          disabled={busy || resendIn > 0}
          onClick={onResend}
          className="min-h-11 text-sm font-semibold text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
        >
          {resendIn ? `New code in ${resendIn} s` : "Send a new code"}
        </button>
      </div>
    </>
  );
}

/**
 * Signing in takes an email and a code. Creating an account asks for the details first, then for
 * the same code. An unknown email on the sign-in side continues to the details, so nobody is stuck.
 */
function BorrowerForm({
  title,
  startCreating,
  onDone,
}: {
  title: string;
  startCreating: boolean;
  onDone: (result: SignedIn) => void;
}) {
  const [draft] = useState(readDraft);
  const [creating, setCreating] = useState(
    draft && draft.step !== "START" ? draft.creating : startCreating
  );
  const [step, setStep] = useState<Step>(draft?.step ?? "START");
  const [email, setEmail] = useState(() => {
    if (draft?.email) return draft.email;
    try {
      return localStorage.getItem(EMAIL_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [code, setCode] = useState("");
  const [name, setName] = useState(draft?.name ?? "");
  const [phone, setPhone] = useState(draft?.phone ?? "");
  const [phoneError, setPhoneError] = useState("");
  const [membership, setMembership] = useState(draft?.membership ?? "IEEE");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useCountdown();

  useEffect(
    () => saveDraft({ creating, step, email, name, phone, membership }),
    [creating, step, email, name, phone, membership]
  );

  const checkPhone = () => {
    const wrong = isPhoneNumber(phone.trim()) ? "" : "Enter a phone number with at least 8 digits.";
    setPhoneError(wrong);
    return !wrong;
  };

  const askDetails = step === "PROFILE" || (creating && step === "START");

  const send = async (current: Step, typedCode = code) => {
    if (busy) return;
    if (askDetails && !checkPhone()) {
      document.getElementById("borrower-phone")?.focus();
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = await api<SignInResult>(
        "/api/v1/auth/borrower",
        post({
          email: email.trim().toLowerCase(),
          ...(current !== "START" && { code: typedCode }),
          ...(current !== "START" &&
            (creating || current === "PROFILE") && {
              name: name.trim(),
              phone: phone.trim(),
              membership,
            }),
        })
      );
      if (result.codeRequired) {
        setCode("");
        setResendIn(RESEND_AFTER);
        setStep("CODE");
      } else if (result.profileRequired) setStep("PROFILE");
      else {
        try {
          localStorage.setItem(EMAIL_KEY, email.trim().toLowerCase());
          // Older versions kept the whole profile in the browser; it is no longer needed.
          localStorage.removeItem("sb_borrower_profile");
        } catch {
          /* Sign-in works without remembering the email. */
        }
        onDone({ name: result.user?.name ?? "", created: Boolean(result.created) });
      }
    } catch (cause) {
      if (current === "CODE") setCode("");
      setError(cause instanceof Error ? cause.message : "Could not sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const heading = step === "CODE" ? "Check your email" : askDetails ? "Create your account" : title;
  const action =
    step === "PROFILE" || (creating && step === "CODE")
      ? "Create my account"
      : step === "CODE"
        ? "Continue"
        : "Send me a code";

  return (
    <>
      <DialogHeader>
        {creating && step !== "PROFILE" && (
          <p className="text-xs font-semibold text-primary">Step {step === "START" ? 1 : 2} of 2</p>
        )}
        <DialogTitle className="text-xl">{heading}</DialogTitle>
        <DialogDescription>
          {step === "CODE" ? (
            <>
              We sent a 6-digit code to{" "}
              <strong className="break-all text-foreground">{email.trim()}</strong>. Check your spam
              folder too.
            </>
          ) : step === "PROFILE" ? (
            <>
              There is no account for{" "}
              <strong className="break-all text-foreground">{email.trim()}</strong> yet. Add your
              details to create it.
            </>
          ) : creating ? (
            "To borrow equipment. No password: we confirm your email with a code."
          ) : (
            "Enter your email and we will send you a 6-digit code. No password."
          )}
        </DialogDescription>
      </DialogHeader>

      {step === "START" && (
        <div
          role="group"
          aria-label="Do you have an account?"
          className="relative grid grid-cols-2 rounded-full border border-border bg-surface-subtle p-1"
        >
          <span
            aria-hidden="true"
            className={cn(
              "absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-primary transition-transform duration-300 ease-out",
              creating && "translate-x-full"
            )}
          />
          {[
            { label: "Sign in", value: false },
            { label: "Create account", value: true },
          ].map((choice) => (
            <button
              key={choice.label}
              type="button"
              aria-pressed={creating === choice.value}
              onClick={() => {
                setError("");
                setCreating(choice.value);
              }}
              className={cn(
                "relative min-h-11 rounded-full text-sm font-semibold transition-colors",
                creating === choice.value
                  ? "text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {choice.label}
            </button>
          ))}
        </div>
      )}

      <form
        key={`${step}${askDetails}`}
        className="page-enter space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send(step);
        }}
      >
        {askDetails && (
          <Field
            label="Full name"
            id="borrower-name"
            autoComplete="name"
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
        {step === "START" && (
          <Field
            label="Email address"
            id="borrower-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@insat.ucar.tn"
          />
        )}
        {askDetails && (
          <>
            <Field
              label="Phone number"
              id="borrower-phone"
              type="tel"
              autoComplete="tel"
              maxLength={50}
              value={phone}
              error={phoneError}
              onBlur={() => phone.trim() && checkPhone()}
              onChange={(e) => {
                setPhone(e.target.value);
                setPhoneError("");
              }}
              placeholder="+216 98 765 432"
            />
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-semibold text-foreground">
                Are you an IEEE member?
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["IEEE", "IEEE member"],
                    ["EXTERNAL", "Not a member"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={membership === value}
                    onClick={() => setMembership(value)}
                    className={cn(
                      "min-h-11 rounded-full border text-sm font-semibold transition-colors",
                      membership === value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card text-foreground hover:bg-muted"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}
        {step === "CODE" && (
          <CodeStep
            id="borrower-code"
            code={code}
            onCode={setCode}
            onComplete={(digits) => void send("CODE", digits)}
            busy={busy}
            back="Change email"
            onBack={() => {
              setError("");
              setStep("START");
            }}
            resendIn={resendIn}
            onResend={() => void send("START")}
          />
        )}
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" disabled={busy} className="w-full">
          {busy ? "Please wait…" : action}
        </Button>
        {askDetails && (
          <p className="text-center text-xs text-muted-foreground">
            This creates a borrower account. Board accounts are created by the administrator.
          </p>
        )}
      </form>
    </>
  );
}

/** Staff prove two things: the password, then the mailbox of the account. */
function StaffForm({ onDone }: { onDone: (result: SignedIn) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [askCode, setAskCode] = useState(false);
  const [resendIn, setResendIn] = useCountdown();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (typedCode?: string) => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const { codeRequired, user } = await api<SignInResult>(
        "/api/v1/auth/board-login",
        post({ email: email.trim().toLowerCase(), password, code: typedCode })
      );
      if (codeRequired) {
        setCode("");
        setAskCode(true);
        setResendIn(RESEND_AFTER);
      } else onDone({ name: user?.name ?? "", created: false });
    } catch (cause) {
      setCode("");
      setError(cause instanceof Error ? cause.message : "Unable to sign in right now.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-xl">
          {askCode ? "Check your email" : "Board Staff Sign In"}
        </DialogTitle>
        <DialogDescription>
          {askCode ? (
            <>
              Your password is right. To be sure it is you, type the 6-digit code we sent to{" "}
              <strong className="break-all text-foreground">{email.trim()}</strong>.
            </>
          ) : (
            "Board accounts are created by the administrator. Use the email and password you received."
          )}
        </DialogDescription>
      </DialogHeader>
      <form
        key={String(askCode)}
        className="page-enter space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send(askCode ? code : undefined);
        }}
      >
        {askCode ? (
          <CodeStep
            id="staff-code"
            code={code}
            onCode={setCode}
            onComplete={(digits) => void send(digits)}
            busy={busy}
            back="Back"
            onBack={() => {
              setError("");
              setAskCode(false);
            }}
            resendIn={resendIn}
            onResend={() => void send()}
          />
        ) : (
          <>
            <Field
              label="Staff email"
              id="staff-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Field
              label="Password"
              id="staff-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </>
        )}
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" disabled={busy} className="w-full">
          {busy ? "Please wait…" : askCode ? "Continue" : "Sign In"}
        </Button>
      </form>
    </>
  );
}

export function BorrowerAuthModal({
  isOpen,
  onClose,
  onSuccess,
  initialMode,
  title,
}: BorrowerAuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  useEffect(() => {
    if (isOpen) setMode(initialMode);
  }, [isOpen, initialMode]);
  const staff = mode === "STAFF";
  const done = (result: SignedIn) => {
    clearDraft();
    onClose();
    onSuccess(result);
  };
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        {staff ? (
          <StaffForm onDone={done} />
        ) : (
          <BorrowerForm
            key={mode}
            title={initialMode === "STAFF" ? "Sign in to borrow" : title}
            startCreating={mode === "CREATE"}
            onDone={done}
          />
        )}
        <button
          type="button"
          onClick={() => setMode(staff ? "SIGN_IN" : "STAFF")}
          className="mx-auto inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground hover:underline"
        >
          {staff ? <UserCheck className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
          {staff ? "I want to borrow equipment" : "Board staff sign-in"}
        </button>
      </DialogContent>
    </Dialog>
  );
}
