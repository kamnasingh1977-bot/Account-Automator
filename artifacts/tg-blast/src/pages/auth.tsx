import { useState } from "react";
import { useLocation } from "wouter";
import { useSendCode, useVerifyCode, useGetAuthStatus } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import welcomeBanner from "@assets/photo_2026-05-08_22-03-59_1778258529001.jpg";

type Step = "phone" | "code" | "2fa";

export default function AuthPage() {
  const { data: auth, isLoading: authLoading } = useGetAuthStatus();
  const sendCode = useSendCode();
  const verifyCode = useVerifyCode();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [phoneCodeHash, setPhoneCodeHash] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");

  if (authLoading) {
    return <Skeleton className="w-full h-64 border border-border" />;
  }

  if (auth?.loggedIn) {
    return (
      <div className="space-y-6 max-w-2xl">
        {/* Welcome Banner */}
        <div className="relative rounded-lg overflow-hidden border border-primary/30">
          <img
            src={welcomeBanner}
            alt="Midnight Auto DM"
            className="w-full h-56 object-cover object-top opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/60 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-5">
            <h1 className="text-xl font-bold text-primary tracking-tight leading-tight">
              🌙 Midnight Auto DM &amp; Networking Hub
            </h1>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed max-w-lg">
              Welcome to the most powerful automated network engine on Telegram. Designed for seamless
              mass direct messaging, rapid pending request approvals, and highly efficient message forwarding.
            </p>
          </div>
        </div>

        {/* Account Info */}
        <div className="grid grid-cols-2 gap-3">
          <Card className="p-4 border-primary/30 bg-primary/5">
            <Label className="text-xs text-primary/70 uppercase tracking-wider">Account</Label>
            <div className="text-base font-mono mt-1 text-foreground">
              👤 {auth.username ? `@${auth.username}` : auth.firstName ?? "N/A"}
            </div>
          </Card>
          <Card className="p-4 border-primary/30 bg-primary/5">
            <Label className="text-xs text-primary/70 uppercase tracking-wider">Phone</Label>
            <div className="text-base font-mono mt-1 text-foreground">
              🆔 {auth.phone ?? "N/A"}
            </div>
          </Card>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-start px-4 gap-2" onClick={() => navigate("/campaign")}>
              🎯 Set Target
            </Button>
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-start px-4 gap-2" onClick={() => navigate("/campaign")}>
              ✉️ Set DM Message
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-start px-4 gap-2">
              ⭐ Premium
            </Button>
            <Button className="h-11 bg-primary text-primary-foreground hover:bg-primary/90 font-sans text-sm justify-start px-4 gap-2" onClick={() => navigate("/campaign")}>
              🚀 Start Campaign
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-destructive/10 hover:text-destructive hover:border-destructive/50 font-sans text-sm justify-start px-4 gap-2">
              ⏹️ Stop Campaign
            </Button>
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-start px-4 gap-2">
              ▶️ Resume Campaign
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-start px-4 gap-2" onClick={() => navigate("/history")}>
              📊 Status
            </Button>
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-start px-4 gap-2">
              💎 My Plan
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-start px-4 gap-2">
              🎁 Gift Code
            </Button>
            <Button variant="outline" className="h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-start px-4 gap-2">
              ➕ Add Account
            </Button>
          </div>
          <Button variant="outline" className="w-full h-11 border-border text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/50 font-sans text-sm justify-center gap-2">
            📞 Support
          </Button>
        </div>
      </div>
    );
  }

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim()) return;
    sendCode.mutate(
      { data: { phone: phone.trim() } },
      {
        onSuccess: (data) => {
          setPhoneCodeHash(data.phoneCodeHash);
          setStep("code");
          toast({
            title: "Code Sent",
            description: "Check your Telegram app — a login code has been sent.",
          });
        },
        onError: (err) => {
          const msg = (err as { error?: string }).error ?? "Failed to send code";
          toast({ variant: "destructive", title: "Send Failed", description: msg });
        },
      }
    );
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    verifyCode.mutate(
      { data: { phone, phoneCodeHash, code: code.trim() } },
      {
        onSuccess: () => {
          toast({ title: "Logged In", description: "Authentication successful!" });
          window.location.reload();
        },
        onError: (err) => {
          const msg = (err as { error?: string }).error ?? "Failed to verify code";
          if (msg === "2FA_REQUIRED") {
            setStep("2fa");
            toast({
              title: "2FA Required",
              description: "Your account has Two-Factor Authentication. Please enter your password.",
            });
          } else {
            toast({ variant: "destructive", title: "Verification Failed", description: msg });
          }
        },
      }
    );
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    verifyCode.mutate(
      { data: { phone, phoneCodeHash, code: code.trim(), password: password } },
      {
        onSuccess: () => {
          toast({ title: "Logged In", description: "2FA verified successfully!" });
          window.location.reload();
        },
        onError: (err) => {
          const msg = (err as { error?: string }).error ?? "Failed to verify 2FA password";
          toast({ variant: "destructive", title: "2FA Failed", description: msg });
        },
      }
    );
  };

  const handleResendCode = () => {
    setStep("phone");
    setCode("");
    setPassword("");
    setPhoneCodeHash("");
  };

  // ── UI ────────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6 max-w-md">
      {/* Banner */}
      <div className="relative rounded-lg overflow-hidden border border-border">
        <img
          src={welcomeBanner}
          alt="Midnight Auto DM"
          className="w-full h-44 object-cover object-top opacity-60"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-4">
          <h1 className="text-lg font-bold text-primary tracking-tight">
            🌙 Midnight Auto DM &amp; Networking Hub
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Sign in with your Telegram account to continue.
          </p>
        </div>
      </div>

      {/* Step indicator */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
        <span className={step === "phone" ? "text-primary font-semibold" : ""}>1. Phone</span>
        <span className="opacity-30">›</span>
        <span className={step === "code" ? "text-primary font-semibold" : ""}>2. OTP Code</span>
        <span className="opacity-30">›</span>
        <span className={step === "2fa" ? "text-primary font-semibold" : ""}>3. 2FA Password</span>
      </div>

      <Card className="p-6 border-border">

        {/* ── Step 1: Phone number ── */}
        {step === "phone" && (
          <form onSubmit={handleSendCode} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="phone">Phone Number</Label>
              <Input
                id="phone"
                placeholder="+91 98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                autoFocus
                className="bg-background border-border focus-visible:ring-primary font-mono"
              />
              <p className="text-xs text-muted-foreground">
                Include country code (e.g. +91 for India, +1 for US).
              </p>
            </div>
            <Button
              type="submit"
              className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={sendCode.isPending}
            >
              {sendCode.isPending ? "Sending..." : "Send OTP Code →"}
            </Button>
          </form>
        )}

        {/* ── Step 2: OTP code ── */}
        {step === "code" && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="space-y-1 mb-1">
              <p className="text-sm text-muted-foreground">
                A login code was sent to <span className="text-foreground font-mono">{phone}</span>
                {" "}via Telegram.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="code">OTP Code</Label>
              <Input
                id="code"
                placeholder="12345"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                autoFocus
                inputMode="numeric"
                className="bg-background border-border focus-visible:ring-primary font-mono tracking-widest text-lg text-center"
              />
              <p className="text-xs text-muted-foreground">
                Enter the code from your Telegram app or SMS.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleResendCode}
                disabled={verifyCode.isPending}
                className="w-1/3 text-xs"
              >
                ← Back
              </Button>
              <Button
                type="submit"
                className="w-2/3 bg-primary text-primary-foreground hover:bg-primary/90"
                disabled={verifyCode.isPending}
              >
                {verifyCode.isPending ? "Verifying..." : "Verify Code →"}
              </Button>
            </div>
          </form>
        )}

        {/* ── Step 3: 2FA password ── */}
        {step === "2fa" && (
          <form onSubmit={handleVerify2fa} className="space-y-4">
            <div className="space-y-1 mb-1">
              <div className="flex items-center gap-2 text-amber-500">
                <span className="text-lg">🔐</span>
                <span className="text-sm font-semibold">Two-Factor Authentication</span>
              </div>
              <p className="text-sm text-muted-foreground">
                Your account has 2FA enabled. Enter your Telegram cloud password to continue.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">2FA Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="Your Telegram 2FA password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoFocus
                className="bg-background border-border focus-visible:ring-primary font-mono"
              />
              <p className="text-xs text-muted-foreground">
                This is the cloud password you set in Telegram Settings → Privacy → Two-Step Verification.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleResendCode}
                disabled={verifyCode.isPending}
                className="w-1/3 text-xs"
              >
                ← Restart
              </Button>
              <Button
                type="submit"
                className="w-2/3 bg-primary text-primary-foreground hover:bg-primary/90"
                disabled={verifyCode.isPending}
              >
                {verifyCode.isPending ? "Verifying..." : "Confirm Password →"}
              </Button>
            </div>
          </form>
        )}

      </Card>
    </div>
  );
}
