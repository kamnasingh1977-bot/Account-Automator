import { useState } from "react";
import { useSendCode, useVerifyCode, useGetAuthStatus } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";

export default function AuthPage() {
  const { data: auth, isLoading: authLoading } = useGetAuthStatus();
  const sendCode = useSendCode();
  const verifyCode = useVerifyCode();
  const { toast } = useToast();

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
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-primary mb-2">SYSTEM STATUS: ONLINE</h1>
          <p className="text-muted-foreground">Active connection established.</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-4 border-primary/30 bg-primary/5">
            <Label className="text-xs text-primary/70">USERNAME</Label>
            <div className="text-lg mt-1">{auth.username || "N/A"}</div>
          </Card>
          <Card className="p-4 border-primary/30 bg-primary/5">
            <Label className="text-xs text-primary/70">NAME</Label>
            <div className="text-lg mt-1">{auth.firstName || "N/A"}</div>
          </Card>
          <Card className="p-4 border-primary/30 bg-primary/5">
            <Label className="text-xs text-primary/70">PHONE</Label>
            <div className="text-lg mt-1">{auth.phone || "N/A"}</div>
          </Card>
          <Card className="p-4 border-primary/30 bg-primary/5">
            <Label className="text-xs text-primary/70">ACCESS LEVEL</Label>
            <div className="text-lg mt-1 text-primary">OPERATOR</div>
          </Card>
        </div>
      </div>
    );
  }

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone) return;
    
    sendCode.mutate({ data: { phone } }, {
      onSuccess: (data) => {
        setPhoneCodeHash(data.phoneCodeHash);
        setStep("code");
        toast({
          title: "CODE DISPATCHED",
          description: "Check your Telegram app for the auth code.",
        });
      },
      onError: (err) => {
        toast({
          variant: "destructive",
          title: "ERROR",
          description: err.error || "Failed to send code",
        });
      }
    });
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code) return;

    verifyCode.mutate({
      data: { phone, phoneCodeHash, code, password: password || undefined }
    }, {
      onSuccess: () => {
        toast({
          title: "CONNECTION ESTABLISHED",
          description: "Auth successful. Reloading...",
        });
        window.location.reload();
      },
      onError: (err) => {
        toast({
          variant: "destructive",
          title: "AUTH FAILURE",
          description: err.error || "Failed to verify code",
        });
      }
    });
  };

  return (
    <div className="space-y-6 max-w-md">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-primary mb-2">INITIALIZE CONNECTION</h1>
        <p className="text-muted-foreground">Authenticate to access blast protocols.</p>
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
                data-testid="input-phone"
              />
              <p className="text-xs text-muted-foreground">Include country code.</p>
            </div>
            <Button 
              type="submit" 
              className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={sendCode.isPending}
              data-testid="button-send-code"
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
                data-testid="input-code"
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
                data-testid="input-password"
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
                data-testid="button-verify"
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
