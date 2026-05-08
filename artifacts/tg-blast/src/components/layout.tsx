import { Link, useLocation } from "wouter";
import { Terminal, History, Send, LogOut } from "lucide-react";
import { useGetAuthStatus, useLogout } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { data: auth } = useGetAuthStatus();
  const logout = useLogout();

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row">
      {/* Sidebar */}
      <div className="w-full md:w-64 border-b md:border-b-0 md:border-r border-border bg-card flex flex-col">
        <div className="p-4 border-b border-border flex items-center gap-2">
          <Terminal className="w-5 h-5 text-primary" />
          <span className="font-bold tracking-wider text-primary">TG_BLAST</span>
        </div>
        
        <nav className="flex-1 p-4 space-y-2">
          <Link href="/" className={`flex items-center gap-3 px-3 py-2 text-sm transition-colors border border-transparent hover:border-primary/50 hover:bg-primary/10 hover:text-primary ${location === '/' ? 'bg-primary/20 text-primary border-primary/50' : 'text-muted-foreground'}`}>
            <Terminal className="w-4 h-4" />
            <span>ACCOUNT</span>
          </Link>
          
          <Link href="/campaign" className={`flex items-center gap-3 px-3 py-2 text-sm transition-colors border border-transparent hover:border-primary/50 hover:bg-primary/10 hover:text-primary ${location === '/campaign' ? 'bg-primary/20 text-primary border-primary/50' : 'text-muted-foreground'}`}>
            <Send className="w-4 h-4" />
            <span>NEW BLAST</span>
          </Link>
          
          <Link href="/history" className={`flex items-center gap-3 px-3 py-2 text-sm transition-colors border border-transparent hover:border-primary/50 hover:bg-primary/10 hover:text-primary ${location === '/history' ? 'bg-primary/20 text-primary border-primary/50' : 'text-muted-foreground'}`}>
            <History className="w-4 h-4" />
            <span>HISTORY</span>
          </Link>
        </nav>

        {auth?.loggedIn && (
          <div className="p-4 border-t border-border space-y-4">
            <div className="text-xs text-muted-foreground break-all">
              ID: {auth.username || auth.phone}
            </div>
            <Button 
              variant="outline" 
              className="w-full justify-start text-muted-foreground hover:text-destructive hover:border-destructive hover:bg-destructive/10"
              onClick={() => logout.mutate(undefined, { onSuccess: () => window.location.reload() })}
            >
              <LogOut className="w-4 h-4 mr-2" />
              TERMINATE
            </Button>
          </div>
        )}
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col h-[100dvh] overflow-hidden">
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="max-w-4xl mx-auto w-full">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
