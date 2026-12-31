import { useState, useRef, useEffect, lazy, Suspense } from "react";
import { Send, Bot, User, Sparkles, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import type { ForecastData } from "./ForecastChart";

// recharts and its d3 helpers are ~320 KB and this panel renders on the
// homepage, so a static import put the whole charting stack in the entry
// chunk for a chart that only appears once the assistant returns forecast
// data. The type import above is erased at compile time and costs nothing.
const ForecastChart = lazy(() => import("./ForecastChart").then((m) => ({ default: m.ForecastChart })));

interface Message {
  role: "user" | "assistant";
  content: string;
  forecasts?: ForecastData[];
  isError?: boolean;
}

const suggestedPrompts = [
  "How do you value a stock?",
  "Explain dollar-cost averaging",
  "Analyze AAPL performance",
  "Which large caps look undervalued?",
];

interface AIChatProps {
  onResetSize?: () => void;
}

const AIChat = ({ onResetSize }: AIChatProps) => {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content: "Ask about any stock, our fair values, or how we value companies.",
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hasInteracted) return;
    const el = messagesContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, hasInteracted]);

  const sendMessage = async (messageText: string) => {
    if (!messageText.trim() || isLoading) return;

    setHasInteracted(true);
    const userMessage: Message = { role: "user", content: messageText };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsLoading(true);

    try {
      // Only send clean (non-error) history to the model so prior failed
      // turns don't poison the response.
      const history = [...messages, userMessage]
        .filter((m) => !m.isError)
        .map(({ role, content }) => ({ role, content }));
      const response = await supabase.functions.invoke("ai-chat", {
        body: { messages: history },
      });

      if (response.error) throw new Error(response.error.message);

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: response.data.response,
          forecasts: response.data.forecasts ?? [],
        },
      ]);
    } catch (error) {
      console.error("Chat error:", error);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "Sorry, I encountered an error. Please try again.", isError: true },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (input.trim()) sendMessage(input);
  };

  return (
    <div ref={containerRef} className="r-widget group/chat relative flex h-[640px] max-h-[1200px] min-h-[420px] resize-y flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-white/[0.06] px-6 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-full border border-primary/30 bg-primary/10">
          <Sparkles className="h-4 w-4 text-primary" strokeWidth={2} />
        </div>
        <div className="flex-1">
          <p className="text-[15px] font-semibold text-foreground">Ask Vantage</p>
          <p className="r-mono mt-0.5 text-[12px]">Answers use our valuation data · not investment advice</p>
        </div>
      </div>

      {/* Messages */}
      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2 scrollbar-hide">
        {messages.map((message, index) => (
          <div key={index} className={cn("flex gap-2.5 animate-fade-in", message.role === "user" ? "flex-row-reverse" : "")}>
            <div className={cn(
              "w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 border",
              message.role === "user" ? "bg-primary text-primary-foreground border-primary/20" : "bg-foreground/[0.06] text-foreground border-foreground/10"
            )}>
              {message.role === "user" ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
            </div>
            <div className={cn(
              "rounded-2xl px-3 py-2 border",
              message.role === "user"
                ? "max-w-[92%] bg-primary text-primary-foreground rounded-tr-sm border-primary/20"
                : message.forecasts && message.forecasts.length > 0
                  ? "w-full bg-foreground/[0.04] text-foreground rounded-tl-sm border-foreground/[0.06]"
                  : "max-w-[92%] bg-foreground/[0.04] text-foreground rounded-tl-sm border-foreground/[0.06]"
            )}>
              <p className="text-sm leading-snug whitespace-pre-line">{message.content}</p>
              {message.forecasts && message.forecasts.length > 0 && (
                <div className="space-y-3 mt-3">
                  <Suspense fallback={<div className="h-48 animate-pulse rounded-lg bg-foreground/[0.04]" />}>
                    {message.forecasts.map((f) => (
                      <ForecastChart key={f.symbol} forecast={f} />
                    ))}
                  </Suspense>
                </div>
              )}
            </div>
          </div>
        ))}
        {isLoading && (
          <div className="flex gap-2.5 animate-fade-in">
            <div className="w-8 h-8 rounded-full bg-foreground/[0.06] border border-foreground/10 flex items-center justify-center">
              <Bot className="w-3.5 h-3.5 text-foreground" />
            </div>
            <div className="bg-foreground/[0.04] border border-foreground/[0.06] rounded-2xl rounded-tl-sm px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <Loader2 className="w-3 h-3 animate-spin text-primary" />
                <span className="text-xs text-muted-foreground">Thinking...</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Suggested Prompts */}
      {messages.length === 1 && (
        <div className="px-5 pb-3 space-y-2">
          <p className="r-mono text-[12px] uppercase">Try asking</p>
          <div className="flex flex-wrap gap-1.5">
            {suggestedPrompts.map((prompt) => (
              <button
                key={prompt}
                onClick={() => sendMessage(prompt)}
                className="rounded-full border border-white/10 px-3.5 py-1.5 text-[13px] text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input */}
      <form onSubmit={handleSubmit} className="border-t border-white/[0.06] px-6 py-4">
        <div className="relative flex items-center">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Ask Vantage a question"
            placeholder="Ask anything..."
            disabled={isLoading}
            className="h-11 flex-1 rounded-full border-white/10 bg-white/[0.03] pl-4 pr-12 text-sm transition-colors placeholder:text-muted-foreground/60 focus:border-primary/50"
          />
          <Button
            type="submit"
            size="sm"
            aria-label="Send message"
            disabled={isLoading || !input.trim()}
            className="absolute right-1.5 h-8 w-8 rounded-full bg-primary p-0 text-primary-foreground hover:bg-primary/90 disabled:bg-white/10 disabled:text-foreground/40"
          >
            <Send aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
          </Button>
        </div>
        {onResetSize && (
          <button
            type="button"
            onClick={() => {
              onResetSize();
              if (containerRef.current) {
                containerRef.current.style.height = "640px";
              }
            }}
            className="mt-2 flex items-center justify-center gap-1 text-[10px] text-muted-foreground/40 hover:text-muted-foreground transition-colors w-full"
          >
            <RotateCcw className="w-3 h-3" />
            Reset sizing
          </button>
        )}
      </form>
      {/* Resize hint */}
      <div className="pointer-events-none absolute bottom-1 right-2 text-[9px] uppercase tracking-[0.18em] text-muted-foreground/40 opacity-0 group-hover/chat:opacity-100 transition-opacity">
        drag to resize
      </div>
    </div>
  );
};

export default AIChat;
