import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, PackageCheck, ShieldCheck, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";

import { roleLabel, type OpenAuth, type User } from "@/app/types";

export function AccessGate({
  user,
  title,
  staff = false,
  onOpenAuth,
  onCloseAuth,
}: {
  user: User | null;
  title: string;
  staff?: boolean;
  onOpenAuth: OpenAuth;
  onCloseAuth: () => void;
}) {
  // The sign-in opens by itself, and closes again when the person leaves the page.
  const signedIn = Boolean(user);
  const mode = staff ? "STAFF" : "SIGN_IN";
  useEffect(() => {
    if (signedIn) return;
    onOpenAuth(mode, title);
    return onCloseAuth;
  }, [signedIn, mode, title, onOpenAuth, onCloseAuth]);

  if (user) {
    return (
      <div className="mx-4 sm:mx-auto mt-6 max-w-md p-6 bg-card border border-border rounded-2xl shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-primary/10 text-primary mx-auto flex items-center justify-center">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          ACCOUNT STATUS
        </div>
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="text-sm text-muted-foreground">
          Signed in as <strong className="text-foreground">{user.name}</strong>. Your role is{" "}
          <strong className="text-primary">{roleLabel(user.role)}</strong>.
        </p>
        <Button asChild className="w-full min-h-11">
          <Link to="/app/equipment">
            <span>Browse equipment catalogue</span>
            <ArrowRight className="w-4 h-4 ml-2" />
          </Link>
        </Button>
      </div>
    );
  }

  const Icon = staff ? ShieldCheck : PackageCheck;
  return (
    <div className="reveal mx-4 sm:mx-auto mt-6 max-w-md p-6 bg-card border border-border rounded-2xl shadow-sm text-center space-y-4">
      <div className="w-12 h-12 rounded-full bg-primary/10 text-primary mx-auto flex items-center justify-center">
        <Icon className="w-6 h-6" />
      </div>
      <h1 className="text-xl font-bold">{title}</h1>
      <p className="text-sm text-muted-foreground">
        {staff
          ? "Sign in with your staff email and password. Board accounts are created by the administrator."
          : "Follow your requests, show your QR and see when your equipment is due back."}
      </p>
      <Button onClick={() => onOpenAuth(mode, title)} className="w-full min-h-11 font-bold gap-2">
        {staff ? "Board Staff Sign In" : "Sign in"}
        <ArrowRight className="w-4 h-4" />
      </Button>
      {!staff && (
        <Button
          variant="outline"
          onClick={() => onOpenAuth("CREATE", title)}
          className="w-full min-h-11 gap-2"
        >
          <UserPlus className="w-4 h-4" />
          Create an account
        </Button>
      )}
    </div>
  );
}
