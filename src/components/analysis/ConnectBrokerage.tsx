import { useCallback, useEffect, useState } from 'react';
import { usePlaidLink, type PlaidLinkOnSuccessMetadata } from 'react-plaid-link';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Building2, ShieldCheck, Sparkles, AlertCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

type Props = {
  onDemoMode: () => void;
  onLinked: () => void;
  isDemoMode: boolean;
};

/* supabase-js surfaces a non-2xx edge-function reply as FunctionsHttpError,
   whose message is the useless "Edge Function returned a non-2xx status code".
   The real payload is on error.context, which has to be read as a stream. */
async function readFunctionError(error: unknown): Promise<string> {
  const anyErr = error as { context?: { text?: () => Promise<string> }; message?: string };
  let raw: string | undefined;
  try {
    raw = typeof anyErr?.context?.text === 'function'
      ? await anyErr.context.text()
      : anyErr?.message;
  } catch {
    raw = anyErr?.message;
  }
  if (!raw) return 'Brokerage linking is not available right now.';
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error === 'plaid_not_configured') {
      return 'Plaid keys are not configured on the server. Add PLAID_CLIENT_ID and PLAID_SECRET to the function secrets to enable live brokerage linking. You can preview the analysis in Demo Mode below in the meantime.';
    }
    if (parsed?.error === 'unauthorized') return 'Your session expired. Sign in again to link a brokerage.';
    return parsed?.message ?? parsed?.details ?? raw;
  } catch {
    return raw;
  }
}

type Phase = 'idle' | 'preparing' | 'linking' | 'saving' | 'syncing';

const BUSY_LABEL: Record<Phase, string> = {
  idle: 'Connect Brokerage',
  preparing: 'Preparing…',
  linking: 'Waiting for Plaid…',
  saving: 'Saving connection…',
  syncing: 'Importing holdings…',
};

const ConnectBrokerage = ({ onDemoMode, onLinked, isDemoMode }: Props) => {
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState<string | null>(null);
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const { toast } = useToast();

  const busy = phase !== 'idle';

  /* Plaid hands back a short-lived public_token. It is worthless on its own:
     the edge function swaps it for an access_token server-side, so the real
     credential never touches the browser. */
  const onSuccess = useCallback(
    async (publicToken: string, metadata: PlaidLinkOnSuccessMetadata) => {
      setPhase('saving');
      setNotice(null);
      try {
        const { error: exchangeError } = await supabase.functions.invoke('plaid-exchange-token', {
          body: { public_token: publicToken, institution: metadata.institution },
        });
        if (exchangeError) {
          setNotice(await readFunctionError(exchangeError));
          setPhase('idle');
          return;
        }

        setPhase('syncing');
        const { data: sync, error: syncError } = await supabase.functions.invoke('plaid-sync-holdings');
        if (syncError) {
          /* The account is linked even though the first import failed, so do
             not tell the user nothing happened — refresh and let them retry. */
          setNotice(
            `${metadata.institution?.name ?? 'Your brokerage'} is connected, but importing holdings failed: ${await readFunctionError(syncError)}`,
          );
          onLinked();
          setPhase('idle');
          return;
        }

        const count = Number(sync?.holdings ?? 0);
        toast({
          title: `${metadata.institution?.name ?? 'Brokerage'} connected`,
          description: count > 0
            ? `Imported ${count} position${count === 1 ? '' : 's'}.`
            : 'No investment positions were returned for this account.',
        });
        if (count === 0) {
          setNotice('The account linked successfully but returned no investment holdings. Cash-only and credit accounts have nothing to analyse — link a brokerage account to see live analysis.');
        }
        onLinked();
      } catch (e) {
        toast({
          title: 'Connection failed',
          description: e instanceof Error ? e.message : 'Unknown error',
          variant: 'destructive',
        });
      } finally {
        setLinkToken(null);
        setPhase('idle');
      }
    },
    [onLinked, toast],
  );

  const { open, ready } = usePlaidLink({
    token: linkToken,
    onSuccess,
    onExit: (err) => {
      setLinkToken(null);
      setPhase('idle');
      /* A plain dismissal is not an error — only surface real failures. */
      if (err) setNotice(err.display_message ?? err.error_message ?? 'Plaid Link closed before the account was connected.');
    },
  });

  /* usePlaidLink only becomes ready once the token is loaded into the iframe,
     so opening has to wait for that rather than happening inline on click. */
  useEffect(() => {
    if (linkToken && ready && phase === 'preparing') {
      setPhase('linking');
      open();
    }
  }, [linkToken, ready, phase, open]);

  const handleConnect = async () => {
    setPhase('preparing');
    setNotice(null);
    try {
      const { data, error } = await supabase.functions.invoke('plaid-link-token');
      if (error) {
        setNotice(await readFunctionError(error));
        setPhase('idle');
        return;
      }
      const token = (data as { link_token?: string } | null)?.link_token;
      if (!token) {
        setNotice('The server did not return a Plaid link token. Check the plaid-link-token function logs.');
        setPhase('idle');
        return;
      }
      setLinkToken(token);
    } catch (e) {
      toast({
        title: 'Connection failed',
        description: e instanceof Error ? e.message : 'Unknown error',
        variant: 'destructive',
      });
      setPhase('idle');
    }
  };

  return (
    <div className="luxe-glass rounded-3xl p-6 md:p-8">
      <div className="flex items-start gap-4">
        <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
          <Building2 className="w-5 h-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg md:text-xl font-semibold">Connect your brokerage</h2>
          <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
            Link a brokerage account via Plaid to run risk analysis, rebalancing and position reviews against your real holdings. Read-only — we never move money, and your brokerage credentials go to Plaid, never to us.
          </p>

          <div className="flex flex-wrap items-center gap-4 mt-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> Credentials never reach our servers</span>
            <span className="inline-flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Read-only access</span>
          </div>

          <div className="flex flex-wrap gap-3 mt-5">
            <Button onClick={handleConnect} disabled={busy} size="lg" className="rounded-full">
              {BUSY_LABEL[phase]}
            </Button>
            <Button onClick={onDemoMode} variant="outline" size="lg" className="rounded-full">
              {isDemoMode ? 'Demo Mode Active' : 'Preview with Demo Data'}
            </Button>
          </div>

          {notice && (
            <Alert className="mt-5 border-primary/30 bg-primary/5">
              <AlertCircle className="w-4 h-4" />
              <AlertDescription className="text-sm leading-relaxed">{notice}</AlertDescription>
            </Alert>
          )}
        </div>
      </div>
    </div>
  );
};

export default ConnectBrokerage;
