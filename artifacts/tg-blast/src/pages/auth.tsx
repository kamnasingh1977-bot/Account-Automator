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

export default function AuthPage() {
  const { data: auth, isLoading: authLoading } = useGetAuthStatus();
  const sendCode = useSendCode();
  const verifyCode = useVerifyCode();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const [step, setStep] = useState<"phone" | "code">("phone");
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
            <Label className="text-xs text-primary/70 uppercase tracking-wider">ID</Label>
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

  // Not logged in — show login form below the banner
  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone) return;
    sendCode.mutate({ data: { phone } }, {
      onSuccess: (data) => {
        setPhoneCodeHash(data.phoneCodeHash);
        setStep("code");
        toast({ title: "CODE DISPATCHED", description: "Check your Telegram app for the auth code." });
      },
      onError: (err) => {
        toast({ variant: "destructive", title: "ERROR", description: (err as { error?: string }).error ?? "Failed to send code" });
      },
    });
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code) return;
    verifyCode.mutate(
      { data: { phone, phoneCodeHash, code, password: password || undefined } },
      {
        onSuccess: () => {
          toast({ title: "CONNECTION ESTABLISHED", description: "Auth successful. Reloading..." });
          window.location.reload();
        },
        onError: (err) => {
          toast({ variant: "destructive", title: "AUTH FAILURE", description: (err as { error?: string }).error ?? "Failed to verify code" });
        },
      }
    );
  };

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
            Authenticate to access blast protocols.
          </p>
        </div>
      </div>

      <Card className="p-6 border-border">
        {step === "phone" ? (
          <form onSubmit={handleSendCode} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="phone">TARGET PHONE NUMBER</Label>
              <Input
                id="phone"
                placeholder="+1234567890"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                className="bg-background border-border focus-visible:ring-primary font-mono"
              />
              <p className="text-xs text-muted-foreground">Include country code.</p>
            </div>
            <Button
              type="submit"
              className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={sendCode.isPending}
            >
              {sendCode.isPending ? "TRANSMITTING..." : "DISPATCH CODE"}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="code">AUTH CODE</Label>
              <Input
                id="code"
                placeholder="12345"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                className="bg-background border-border focus-visible:ring-primary font-mono tracking-widest"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">2FA PASSWORD (IF REQUIRED)</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="bg-background border-border focus-visible:ring-primary font-mono"
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep("phone")}
                disabled={verifyCode.isPending}
                className="w-1/3"
              >
                ABORT
              </Button>
              <Button
                type="submit"
                className="w-2/3 bg-primary text-primary-foreground hover:bg-primary/90"
                disabled={verifyCode.isPending}
              >
                {verifyCode.isPending ? "VERIFYING..." : "AUTHENTICATE"}
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
