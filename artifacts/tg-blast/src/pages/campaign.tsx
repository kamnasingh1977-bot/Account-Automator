import { useState, useEffect } from "react";
import { useGetAuthStatus, useGetJoinRequests, useStartBlast, useGetBlastStatus } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { AlertCircle, RefreshCw, Send, CheckCircle2, Play } from "lucide-react";
import { Link } from "wouter";

export default function CampaignPage() {
  const { data: auth } = useGetAuthStatus();
  const { toast } = useToast();
  
  const [channelLink, setChannelLink] = useState("");
  const [message, setMessage] = useState("");
  const [delayMs, setDelayMs] = useState("2000");
  
  const { data: joinRequests, refetch: fetchRequests, isFetching: fetchingRequests } = useGetJoinRequests(
    { channelLink },
    { query: { enabled: false } } // manual fetch
  );

  const { data: blastStatus, refetch: fetchBlastStatus } = useGetBlastStatus();
  const startBlast = useStartBlast();

  useEffect(() => {
    let interval: number;
    if (blastStatus?.running) {
      interval = window.setInterval(() => {
        fetchBlastStatus();
      }, 2000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [blastStatus?.running, fetchBlastStatus]);

  if (!auth?.loggedIn) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive" />
        <h2 className="text-xl font-bold">ACCESS DENIED</h2>
        <p className="text-muted-foreground">Authentication required for blast protocols.</p>
        <Link href="/" className="text-primary hover:underline border border-primary px-4 py-2 mt-4 inline-block">
          GO TO AUTH
        </Link>
      </div>
    );
  }

  const handleFetch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelLink) return;
    fetchRequests().catch(() => {
      toast({
        variant: "destructive",
        title: "FETCH FAILED",
        description: "Could not retrieve targets.",
      });
    });
  };

  const handleStartBlast = () => {
    if (!channelLink || !message) return;
    startBlast.mutate({
      data: { channelLink, message, delayMs: parseInt(delayMs) || 2000 }
    }, {
      onSuccess: () => {
        toast({
          title: "BLAST INITIATED",
          description: "Message transmission sequence started.",
        });
        fetchBlastStatus();
      },
      onError: (err) => {
        toast({
          variant: "destructive",
          title: "LAUNCH FAILED",
          description: err.error || "Could not start blast",
        });
      }
    });
  };

  const isRunning = blastStatus?.running;
  const progressPercent = blastStatus ? (blastStatus.total > 0 ? ((blastStatus.sent + blastStatus.failed) / blastStatus.total) * 100 : 0) : 0;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-primary mb-2">CAMPAIGN DEPLOYMENT</h1>
        <p className="text-muted-foreground">Configure and execute target engagement protocol.</p>
      </div>

      <div className="grid gap-6 md:grid-cols-12">
        {/* Left Column: Configuration */}
        <div className="md:col-span-7 space-y-6">
          <Card className="p-6 border-border space-y-4">
            <h2 className="text-sm font-bold tracking-widest border-b border-border pb-2">1. TARGET ACQUISITION</h2>
            <form onSubmit={handleFetch} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="channelLink">CHANNEL LINK / ID</Label>
                <div className="flex gap-2">
                  <Input
                    id="channelLink"
                    placeholder="https://t.me/+"
                    value={channelLink}
                    onChange={(e) => setChannelLink(e.target.value)}
                    className="font-mono flex-1"
                    disabled={isRunning}
                  />
                  <Button type="submit" disabled={fetchingRequests || isRunning || !channelLink} variant="outline" className="shrink-0 border-primary text-primary hover:bg-primary/20">
                    <RefreshCw className={`w-4 h-4 mr-2 ${fetchingRequests ? 'animate-spin' : ''}`} />
                    SCAN
                  </Button>
                </div>
              </div>
            </form>
            
            {joinRequests && (
              <div className="bg-primary/10 border border-primary/30 p-3 flex items-center justify-between">
                <span className="text-sm font-mono text-primary/80">TARGETS ACQUIRED:</span>
                <span className="text-xl font-bold text-primary">{joinRequests.total}</span>
              </div>
            )}
          </Card>

          <Card className="p-6 border-border space-y-4">
            <h2 className="text-sm font-bold tracking-widest border-b border-border pb-2">2. PAYLOAD CONFIGURATION</h2>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="message">MESSAGE PAYLOAD</Label>
                <Textarea
                  id="message"
                  placeholder="Enter transmission payload here..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="font-mono min-h-[160px] resize-y bg-background"
                  disabled={isRunning}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="delay">TRANSMISSION DELAY (MS)</Label>
                <Input
                  id="delay"
                  type="number"
                  value={delayMs}
                  onChange={(e) => setDelayMs(e.target.value)}
                  className="font-mono w-1/3"
                  disabled={isRunning}
                />
              </div>
            </div>
          </Card>
        </div>

        {/* Right Column: Execution & Status */}
        <div className="md:col-span-5 space-y-6">
          <Card className="p-6 border-border flex flex-col items-center justify-center min-h-[160px] bg-card/50">
            <Button 
              size="lg"
              onClick={handleStartBlast}
              disabled={isRunning || !channelLink || !message || startBlast.isPending || (joinRequests?.total === 0)}
              className="w-full py-8 text-lg font-bold tracking-widest uppercase bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-all shadow-[0_0_20px_rgba(0,255,0,0.2)] hover:shadow-[0_0_30px_rgba(0,255,0,0.4)]"
            >
              {isRunning ? (
                <>
                  <RefreshCw className="w-6 h-6 mr-3 animate-spin" />
                  IN PROGRESS
                </>
              ) : (
                <>
                  <Play className="w-6 h-6 mr-3 fill-current" />
                  INITIATE BLAST
                </>
              )}
            </Button>
            {(!joinRequests || joinRequests.total === 0) && !isRunning && (
              <p className="text-xs text-muted-foreground mt-4 text-center">Scan targets before initialization.</p>
            )}
          </Card>

          {blastStatus && (blastStatus.running || blastStatus.total > 0) && (
            <Card className="p-6 border-primary/50 bg-primary/5 space-y-6">
              <h2 className="text-sm font-bold tracking-widest flex items-center gap-2 text-primary">
                {blastStatus.running ? (
                  <><RefreshCw className="w-4 h-4 animate-spin" /> LIVE TELEMETRY</>
                ) : (
                  <><CheckCircle2 className="w-4 h-4" /> TRANSMISSION COMPLETE</>
                )}
              </h2>
              
              <div className="space-y-2">
                <div className="flex justify-between text-xs font-mono text-muted-foreground">
                  <span>PROGRESS</span>
                  <span>{Math.round(progressPercent)}%</span>
                </div>
                <Progress value={progressPercent} className="h-2 bg-background border border-primary/30" />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="p-3 bg-background border border-border">
                  <div className="text-xs text-muted-foreground mb-1">SENT</div>
                  <div className="text-2xl font-bold text-primary">{blastStatus.sent}</div>
                </div>
                <div className="p-3 bg-background border border-border">
                  <div className="text-xs text-muted-foreground mb-1">FAILED</div>
                  <div className="text-2xl font-bold text-destructive">{blastStatus.failed}</div>
                </div>
                <div className="col-span-2 p-3 bg-background border border-border">
                  <div className="text-xs text-muted-foreground mb-1">TOTAL QUEUE</div>
                  <div className="text-xl font-bold">{blastStatus.total}</div>
                </div>
              </div>

              {blastStatus.running && (
                <div className="pt-4 border-t border-primary/20">
                  <div className="text-xs text-primary/70 mb-1">CURRENT TARGET</div>
                  <div className="font-mono text-sm truncate bg-background p-2 border border-primary/20 text-primary">
                    {blastStatus.currentUser || "Searching..."}
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
