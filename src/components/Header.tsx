import { TrendingUp, Bell, User, Menu, Settings, ChevronDown, LogOut, LogIn, BarChart3, SlidersHorizontal, Briefcase, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

const navItems = [
  { label: "Dashboard", href: "/", prefetch: () => import("@/pages/Index") },
  { label: "Markets", href: "/markets", prefetch: () => import("@/pages/Markets") },
  { label: "Screener", href: "/screener", prefetch: () => import("@/pages/Screener") },
  { label: "Portfolio", href: "/portfolio", prefetch: () => import("@/pages/Portfolio") },
  { label: "Analysis", href: "/analysis", prefetch: () => import("@/pages/PortfolioAnalysis") },
  { label: "Chat", href: "/chat", prefetch: () => import("@/pages/Chat") },
];

const Header = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, signOut } = useAuth();
  const { isAdmin: showPhilosophy } = useIsAdmin();


  // Prefetch all main routes on idle so the first navigation is instant
  useEffect(() => {
    const run = () => navItems.forEach((i) => i.prefetch?.());
    const w = window as any;
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(run, { timeout: 1500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(run, 400);
    return () => clearTimeout(t);
  }, []);

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth");
  };

  return (
    <>
    {/* First focusable element on every route. Each page renders its own
        <main>, so the target is resolved on activation rather than needing an
        id added to sixteen separate pages. */}
    <a
      href="#main-content"
      onClick={(event) => {
        const main = document.querySelector("main");
        if (!main) return;
        event.preventDefault();
        if (!main.id) main.id = "main-content";
        main.setAttribute("tabindex", "-1");
        main.focus();
        main.scrollIntoView();
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[300] focus:rounded-full focus:border focus:border-white/20 focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:text-foreground"
    >
      Skip to content
    </a>
    <header className="sticky top-0 z-50 w-full border-b border-white/[0.06] !bg-black/70">
      <div className="r-page relative flex h-16 items-stretch justify-between">
        <div className="flex items-center gap-8 h-full">
          <Link to="/" className="flex items-center gap-2.5 text-[1.25rem] font-semibold tracking-[-0.0625rem] text-foreground"><span aria-hidden className="grid h-7 w-7 place-items-center rounded-[9px] border border-white/10 bg-gradient-to-br from-[#1b1d20] to-black"><span className="h-2.5 w-2.5 rotate-45 border-r-2 border-t-2 border-primary" /></span>Vantage</Link>
          <nav className="hidden md:flex items-center gap-1 h-full">
            {navItems.map((item) => {
              const isActive = location.pathname === item.href;
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  onMouseEnter={() => item.prefetch?.()}
                  onFocus={() => item.prefetch?.()}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "my-auto flex h-9 items-center rounded-full px-3.5 text-sm font-medium transition-colors",
                    isActive ? "bg-white/[0.07] text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 self-center">
          {/* asChild: renders the link itself as the control, so the name sits on the
              one element instead of a nameless <button> nested inside an <a>. */}
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="relative h-8 w-8 hover:bg-secondary/60 transition-colors duration-200"
          >
            <Link to="/alerts" aria-label="Price alerts">
              <Bell className="w-4 h-4 text-muted-foreground" />
              {/* The unread dot that used to sit here was hardcoded: there is no
                  unread state anywhere in the app to drive it, so it was lit for
                  every reader on every page, pointing at a page that holds
                  nothing across a reload (see #22). Restore it when alerts are
                  real, bound to actual unread state. */}
            </Link>
          </Button>
          
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button 
                variant="ghost" 
                size="sm" 
                aria-label="Account menu"
                className="gap-1.5 h-8 hover:bg-secondary/60 transition-colors duration-200"
              >
                <div className="w-6 h-6 rounded-md bg-secondary flex items-center justify-center">
                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground hidden sm:block" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 bg-popover border-border/60">
              {user && (
                <div className="px-3 py-2 text-xs text-muted-foreground truncate border-b border-border/40 mb-1">
                  {user.email}
                </div>
              )}
              {showPhilosophy && (
                <>
                  <DropdownMenuItem asChild>
                    <Link to="/admin/philosophy" className="flex items-center gap-2.5 cursor-pointer">
                      <Settings className="w-4 h-4 text-muted-foreground" />
                      <span className="text-sm">AI Philosophy</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/admin/model" className="flex items-center gap-2.5 cursor-pointer">
                      <Settings className="w-4 h-4 text-muted-foreground" />
                      <span className="text-sm">Model tools</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-border/50" />
                </>
              )}
              {user ? (
                <DropdownMenuItem onClick={handleSignOut} className="flex items-center gap-2.5 cursor-pointer text-red-500 focus:text-red-500">
                  <LogOut className="w-4 h-4" />
                  <span className="text-sm">Sign Out</span>
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem asChild>
                  <Link to="/auth" className="flex items-center gap-2.5 cursor-pointer">
                    <LogIn className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm">Sign In</span>
                  </Link>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Mobile Menu */}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild className="md:hidden">
              <Button variant="ghost" size="icon" aria-label="Open menu" className="h-8 w-8 hover:bg-secondary/60">
                <Menu className="w-4 h-4" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-64 bg-background border-border/40">
              <div className="flex items-center gap-2.5 mb-6 pt-2">
                <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4 text-primary" />
                </div>
                <span className="font-semibold">Vantage</span>
              </div>
              <nav className="flex flex-col gap-0.5">
                {navItems.map((item) => (
                  <Link 
                    key={item.href} 
                    to={item.href}
                    onClick={() => setMobileOpen(false)}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className={cn(
                        "w-full justify-start text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors duration-200 h-9",
                        location.pathname === item.href && "text-foreground bg-secondary/60"
                      )}
                    >
                      {item.label}
                    </Button>
                  </Link>
                ))}
                {showPhilosophy && (
                  <>
                    <div className="h-px bg-border/40 my-2" />
                    <Link 
                      to="/admin/philosophy"
                      onClick={() => setMobileOpen(false)}
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className={cn(
                          "w-full justify-start text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors duration-200 h-9",
                          location.pathname === "/admin/philosophy" && "text-foreground bg-secondary/60"
                        )}
                      >
                        <Settings className="w-4 h-4 mr-2" />
                        AI Settings
                      </Button>
                    </Link>
                  </>
                )}
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
    {/* Mobile bottom navigation — thumb-reachable section switcher */}
    <nav
      aria-label="Primary"
      className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5">
        {[
          { label: "Home", href: "/", icon: TrendingUp },
          { label: "Markets", href: "/markets", icon: BarChart3 },
          { label: "Screener", href: "/screener", icon: SlidersHorizontal },
          { label: "Portfolio", href: "/portfolio", icon: Briefcase },
          { label: "Chat", href: "/chat", icon: MessageSquare },
        ].map((item) => {
          const active = item.href === "/" ? location.pathname === "/" : location.pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              to={item.href}
              className={cn(
                "flex flex-col items-center gap-1 py-2.5 text-[10px] leading-none font-medium transition-colors",
                active ? "text-primary" : "text-muted-foreground",
              )}
            >
              <item.icon className="w-4.5 h-4.5 w-[18px] h-[18px]" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
    </>
  );
};

export default Header;