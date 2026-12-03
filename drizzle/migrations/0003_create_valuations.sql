CREATE TABLE public.valuations (
  ticker text PRIMARY KEY,
  as_of timestamptz NOT NULL DEFAULT now(),
  inputs_hash text NOT NULL,
  result jsonb NOT NULL
);
GRANT ALL ON public.valuations TO service_role;
ALTER TABLE public.valuations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role manages valuations" ON public.valuations FOR ALL TO service_role USING (true) WITH CHECK (true);