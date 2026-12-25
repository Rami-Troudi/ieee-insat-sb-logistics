import { passwordProblem } from "@/shared/contracts";
import { useEffect, useState, type FormEvent } from "react";
import { Check, CheckCircle2, Plus, RefreshCw, ShieldCheck, Trash2, Copy } from "lucide-react";

import { ErrorState } from "@/components/shared/FeedbackStates";
import { LoadingState } from "@/components/shared/LoadingState";
import { PageHeading } from "@/components/shared/PageHeading";
import { PasswordInput } from "@/components/shared/PasswordInput";
import { type Notify } from "@/lib/notice";
import { api, allPages, post, patch, remembered } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

import { type Role, type User } from "@/app/types";
import { generateSecurePassword } from "@/lib/password";

export default function Accounts({ setNotice }: { setNotice: Notify }) {
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [users, setUsers] = useState<User[]>(() => remembered("/api/v1/board/users") ?? []);
  const [loading, setLoading] = useState(!remembered("/api/v1/board/users"));
  const [showAddModal, setShowAddModal] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);

  // Add form state
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<"BOARD" | "SUPERADMIN">("BOARD");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirmation, setNewPasswordConfirmation] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{
    name: string;
    email: string;
    pass: string;
    role: string;
  } | null>(null);
  const [copiedCreatedPass, setCopiedCreatedPass] = useState(false);

  // Reset password form state
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordConfirmation, setResetPasswordConfirmation] = useState("");
  const [copiedResetPass, setCopiedResetPass] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  // Delete user state
  const [deleteUserTarget, setDeleteUserTarget] = useState<User | null>(null);
  const [deleteUserBusy, setDeleteUserBusy] = useState(false);

  const refresh = () =>
    allPages<User>("/api/v1/board/users")
      .then((data) => {
        setUsers(data);
        setLoadError("");
      })
      .catch((error: Error) => setLoadError(error.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    void refresh();
  }, [retry]);

  const openAddModal = () => {
    setNewName("");
    setNewEmail("");
    setNewRole("BOARD");
    setNewPassword("");
    setNewPasswordConfirmation("");
    setShowAddModal(true);
  };

  const openResetModal = (u: User) => {
    setResetTarget(u);
    const password = generateSecurePassword(16);
    setResetPassword(password);
    setResetPasswordConfirmation(password);
    setCopiedResetPass(false);
  };

  const setRole = async (userId: string, role: Role) => {
    try {
      const result = await api<{ signedOut: boolean; passwordNeeded: boolean }>(
        `/api/v1/board/users/${userId}/role`,
        patch({ role })
      );
      setNotice(
        result.passwordNeeded
          ? "Role updated and signed out. This account has no password yet: reset its password so they can sign in."
          : result.signedOut
            ? "Role updated. They must sign in again."
            : "User role updated."
      );
      refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not update user role.", "error");
    }
  };

  const createUser = async (e: FormEvent) => {
    e.preventDefault();
    const weak = passwordProblem(newPassword, { name: newName, email: newEmail });
    if (weak) {
      setNotice(weak, "error");
      return;
    }
    if (newPassword !== newPasswordConfirmation) {
      setNotice("The passwords do not match.", "error");
      return;
    }
    setAddBusy(true);
    try {
      await api(
        "/api/v1/board/users",
        post({
          name: newName.trim(),
          email: newEmail.trim().toLowerCase(),
          role: newRole,
          password: newPassword,
        })
      );
      setNotice(`Board account created for ${newName}.`);
      setCreatedCreds({
        name: newName.trim(),
        email: newEmail.trim().toLowerCase(),
        pass: newPassword,
        role: newRole,
      });
      setShowAddModal(false);
      refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not create account.", "error");
    } finally {
      setAddBusy(false);
    }
  };

  const doResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const weak = passwordProblem(resetPassword, resetTarget);
    if (weak) {
      setNotice(weak, "error");
      return;
    }
    if (resetPassword !== resetPasswordConfirmation) {
      setNotice("The passwords do not match.", "error");
      return;
    }
    setResetBusy(true);
    try {
      await api(`/api/v1/board/users/${resetTarget.id}/password`, {
        method: "PUT",
        body: JSON.stringify({ password: resetPassword }),
      });
      setNotice(`Password reset for ${resetTarget.name}.`);
      setResetTarget(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not reset password.", "error");
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      {loadError && <ErrorState description={loadError} onRetry={() => setRetry((r) => r + 1)} />}
      <PageHeading
        eyebrow="SUPERADMIN · SECURITY"
        title="User Accounts & Roles"
        description="Server-enforced role assignments. Coordinate an initial password with the new account owner, then share the account email with them."
        action={
          <Button variant="default" size="sm" onClick={openAddModal} className="gap-2">
            <Plus className="w-4 h-4" />
            <span>Add Board Member</span>
          </Button>
        }
      />

      {loading ? (
        <LoadingState message="Loading user accounts…" />
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
          <table className="w-full text-xs text-left">
            <thead className="hidden sm:table-header-group bg-surface-subtle border-b border-border text-muted-foreground uppercase text-xs font-semibold">
              <tr>
                <th className="p-3">User</th>
                <th className="p-3">Email</th>
                <th className="p-3">Role</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="block sm:table-row-group divide-y divide-border/60">
              {users.map((u) => (
                <tr
                  key={u.id}
                  className="block sm:table-row p-4 sm:p-0 space-y-3 sm:space-y-0 hover:bg-surface-subtle/50 transition-colors"
                >
                  <td className="block sm:table-cell sm:p-3 font-semibold text-foreground">
                    <div className="text-base sm:text-xs">{u.name}</div>
                    <div className="break-all text-xs font-mono text-muted-foreground sm:hidden">
                      {u.email}
                    </div>
                  </td>
                  <td className="p-3 font-mono text-muted-foreground hidden sm:table-cell">
                    {u.email}
                  </td>
                  <td className="block sm:table-cell sm:p-3">
                    <select
                      aria-label={`Role for ${u.name}`}
                      value={u.role}
                      onChange={(e) => setRole(u.id, e.target.value as Role)}
                      className="w-full sm:w-auto min-h-11 sm:min-h-9 bg-card border border-input rounded-md px-2.5 py-1 font-semibold text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="USER">Member</option>
                      <option value="BOARD">Board Staff</option>
                      <option value="SUPERADMIN">Superadmin</option>
                    </select>
                  </td>
                  <td className="block sm:table-cell sm:p-3">
                    <div className="flex flex-wrap items-center gap-2 sm:gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          try {
                            const willEnable = Boolean(u.disabledAt);
                            await api(
                              `/api/v1/board/users/${u.id}/access`,
                              patch({ enabled: willEnable })
                            );
                            setNotice(willEnable ? "Access enabled." : "Access disabled.");
                            refresh();
                          } catch (e) {
                            setNotice(
                              e instanceof Error ? e.message : "Could not change access.",
                              "error"
                            );
                          }
                        }}
                        className="text-xs h-7 px-2.5 gap-1 border-border"
                      >
                        <span>{u.disabledAt ? "Enable access" : "Disable access"}</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openResetModal(u)}
                        className="text-xs h-7 px-2.5 gap-1 text-primary border-primary/30 hover:bg-primary/5"
                        title="Set a new autogenerated secure password"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>Set Password</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDeleteUserTarget(u)}
                        className="text-xs h-7 px-2 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1"
                        title="Permanently delete user account"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Board Member Modal */}
      <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent className="max-w-md p-6 bg-card border-border sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle>Add Board Member</DialogTitle>
            <DialogDescription>
              Create a Board or Superadmin account and choose its initial password.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createUser} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label htmlFor="new-board-name" className="text-xs font-semibold text-foreground">
                Full Name
              </label>
              <Input
                id="new-board-name"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Rami Ben Ali"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-board-email" className="text-xs font-semibold text-foreground">
                Email Address
              </label>
              <Input
                id="new-board-email"
                required
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="e.g. member@insat.ieee.tn"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-board-role" className="text-xs font-semibold text-foreground">
                Role
              </label>
              <select
                id="new-board-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as "BOARD" | "SUPERADMIN")}
                className="w-full bg-card border border-input rounded-md px-3 py-2 font-semibold text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="BOARD">Board Staff</option>
                <option value="SUPERADMIN">Superadmin</option>
              </select>
            </div>

            {/* Initial Password */}
            <div className="space-y-1.5 p-3 rounded-xl bg-surface-subtle border border-border">
              <label htmlFor="new-board-password" className="text-xs font-semibold text-foreground">
                Initial Password
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <PasswordInput
                    id="new-board-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    required
                    className="font-mono text-xs bg-card select-all font-semibold tracking-wider text-foreground"
                  />
                </div>
              </div>
              <label
                htmlFor="new-board-password-confirmation"
                className="block pt-2 text-xs font-semibold text-foreground"
              >
                Confirm password
              </label>
              <PasswordInput
                id="new-board-password-confirmation"
                value={newPasswordConfirmation}
                onChange={(e) => setNewPasswordConfirmation(e.target.value)}
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
                className="font-mono text-xs bg-card"
              />
              <p className="text-xs text-muted-foreground">
                Use at least 12 characters and coordinate this password with the new account owner.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAddModal(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="default" disabled={addBusy}>
                {addBusy ? "Creating…" : "Create Board Member"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Created Credentials Modal (Success) */}
      <Dialog
        open={Boolean(createdCreds)}
        onOpenChange={(open) => {
          if (!open) setCreatedCreds(null);
        }}
      >
        <DialogContent className="max-w-md p-6 bg-card border-border sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-[var(--success-text)] flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5" />
              <span>Board Account Provisioned</span>
            </DialogTitle>
            <DialogDescription>
              Share these sign-in credentials securely with <strong>{createdCreds?.name}</strong>:
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 pt-2">
            <div className="p-3 rounded-lg bg-surface-subtle border border-border space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground font-semibold">Email:</span>
                <span className="font-mono font-bold text-foreground">{createdCreds?.email}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground font-semibold">Role:</span>
                <span className="font-semibold text-foreground">
                  {createdCreds?.role === "SUPERADMIN" ? "Superadmin" : "Board Staff"}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-border/60">
                <span className="text-muted-foreground font-semibold">Password:</span>
                <span className="font-mono font-bold text-primary tracking-wider">
                  {createdCreds?.pass}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (!createdCreds) return;
                  const text = `IEEE INSAT SB Logistics Credentials:\nEmail: ${createdCreds.email}\nPassword: ${createdCreds.pass}`;
                  void navigator.clipboard.writeText(text);
                  setCopiedCreatedPass(true);
                  setTimeout(() => setCopiedCreatedPass(false), 2000);
                }}
                className="gap-1.5"
              >
                {copiedCreatedPass ? (
                  <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedCreatedPass ? "Copied All" : "Copy Credentials"}</span>
              </Button>
              <Button variant="default" size="sm" onClick={() => setCreatedCreds(null)}>
                Done
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reset Password Modal */}
      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
      >
        <DialogContent className="max-w-md p-6 bg-card border-border sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle>Set New Password</DialogTitle>
            <DialogDescription>
              Set a password to coordinate with <strong>{resetTarget?.name}</strong>. Existing
              sessions will be invalidated.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={doResetPassword} className="space-y-4 pt-2">
            {/* New Password */}
            <div className="space-y-1.5 p-3 rounded-xl bg-surface-subtle border border-border">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="reset-user-password"
                  className="text-xs font-semibold text-foreground"
                >
                  New Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const password = generateSecurePassword(16);
                    setResetPassword(password);
                    setResetPasswordConfirmation(password);
                    setCopiedResetPass(false);
                  }}
                  className="flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Regenerate</span>
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <PasswordInput
                    id="reset-user-password"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    required
                    className="font-mono text-xs bg-card select-all font-semibold tracking-wider text-foreground"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(resetPassword);
                    setCopiedResetPass(true);
                    setTimeout(() => setCopiedResetPass(false), 2000);
                  }}
                  className="text-xs shrink-0 gap-1.5 h-9"
                >
                  {copiedResetPass ? (
                    <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedResetPass ? "Copied" : "Copy"}</span>
                </Button>
              </div>
              <label
                htmlFor="reset-user-password-confirmation"
                className="block pt-2 text-xs font-semibold text-foreground"
              >
                Confirm password
              </label>
              <PasswordInput
                id="reset-user-password-confirmation"
                value={resetPasswordConfirmation}
                onChange={(e) => setResetPasswordConfirmation(e.target.value)}
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
                className="font-mono text-xs bg-card"
              />
              <p className="text-xs text-muted-foreground">
                Use at least 12 characters. You can edit the generated password before saving.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="default" disabled={resetBusy}>
                {resetBusy ? "Saving…" : "Set Password"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete User Modal */}
      <Dialog
        open={Boolean(deleteUserTarget)}
        onOpenChange={(open) => {
          if (!open && !deleteUserBusy) setDeleteUserTarget(null);
        }}
      >
        <DialogContent className="max-w-md p-6 bg-card border-border sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="w-5 h-5" />
              <span>Delete User Account?</span>
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete the account for{" "}
              <strong>{deleteUserTarget?.name}</strong> (
              <code className="text-xs font-mono">{deleteUserTarget?.email}</code>
              )? This will revoke access, remove credentials, and terminate all active sessions.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteUserTarget(null)}
              disabled={deleteUserBusy}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteUserBusy}
              onClick={async () => {
                if (!deleteUserTarget) return;
                setDeleteUserBusy(true);
                try {
                  await api(`/api/v1/board/users/${deleteUserTarget.id}`, { method: "DELETE" });
                  setNotice(`User account "${deleteUserTarget.name}" deleted.`);
                  setDeleteUserTarget(null);
                  refresh();
                } catch (err) {
                  setNotice(
                    err instanceof Error ? err.message : "Could not delete user account.",
                    "error"
                  );
                } finally {
                  setDeleteUserBusy(false);
                }
              }}
            >
              {deleteUserBusy ? "Deleting…" : "Delete Account"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
