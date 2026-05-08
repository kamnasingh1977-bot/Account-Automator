import { useGetCampaignHistory } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CheckCircle2, XCircle, Users } from "lucide-react";

export default function HistoryPage() {
  const { data: history, isLoading } = useGetCampaignHistory();

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-64 w-full border border-border" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-primary mb-2">OPERATION LOGS</h1>
        <p className="text-muted-foreground">Historical records of past transmission campaigns.</p>
      </div>

      <Card className="border-border overflow-hidden">
        <Table>
          <TableHeader className="bg-card">
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="font-mono text-muted-foreground">ID</TableHead>
              <TableHead className="font-mono text-muted-foreground">TARGET CHANNEL</TableHead>
              <TableHead className="font-mono text-muted-foreground">TIMESTAMP</TableHead>
              <TableHead className="font-mono text-muted-foreground text-right">STATS</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(!history || history.length === 0) ? (
              <TableRow className="hover:bg-transparent border-border">
                <TableCell colSpan={4} className="h-32 text-center text-muted-foreground font-mono">
                  NO OPERATIONS RECORDED
                </TableCell>
              </TableRow>
            ) : (
              history.map((campaign) => (
                <TableRow key={campaign.id} className="border-border hover:bg-primary/5 transition-colors">
                  <TableCell className="font-mono text-primary/80">#{campaign.id.toString().padStart(4, '0')}</TableCell>
                  <TableCell className="font-mono max-w-[200px] truncate" title={campaign.channelLink}>
                    {campaign.channelLink}
                  </TableCell>
                  <TableCell className="font-mono text-muted-foreground">
                    {format(new Date(campaign.createdAt), "yyyy-MM-dd HH:mm:ss")}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-4 font-mono">
                      <span className="flex items-center gap-1 text-primary">
                        <CheckCircle2 className="w-3 h-3" /> {campaign.totalSent}
                      </span>
                      <span className="flex items-center gap-1 text-destructive">
                        <XCircle className="w-3 h-3" /> {campaign.totalFailed}
                      </span>
                      <span className="flex items-center gap-1 text-muted-foreground border-l border-border pl-4">
                        <Users className="w-3 h-3" /> {campaign.totalSent + campaign.totalFailed}
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
