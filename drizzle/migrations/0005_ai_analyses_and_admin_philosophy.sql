CREATE TABLE public.ai_analyses (
  ticker text PRIMARY KEY,
  valuation_as_of timestamptz NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  result jsonb NOT NULL
);
GRANT ALL ON public.ai_analyses TO service_role;
ALTER TABLE public.ai_analyses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role manages AI analyses" ON public.ai_analyses FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Philosophy is readable by authenticated users" ON public.investing_philosophy;
CREATE POLICY "Only admins can read philosophy" ON public.investing_philosophy FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));
GRANT ALL ON public.investing_philosophy TO service_role;