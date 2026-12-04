CREATE TABLE public.erp_cache (
  id text PRIMARY KEY,
  rate numeric NOT NULL,
  as_of date NOT NULL,
  source text NOT NULL,
  refreshed_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.erp_cache TO service_role;
ALTER TABLE public.erp_cache ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.valuation_reviews (
  ticker text PRIMARY KEY,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
  fair_value numeric,
  price numeric,
  reason text,
  engine_version text,
  flagged_at timestamptz NOT NULL DEFAULT now(),
  approved_fair_value numeric,
  approved_by uuid,
  approved_at timestamptz
);
GRANT SELECT, UPDATE ON public.valuation_reviews TO authenticated;
GRANT ALL ON public.valuation_reviews TO service_role;
ALTER TABLE public.valuation_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can view valuation reviews" ON public.valuation_reviews FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Admins can approve valuation reviews" ON public.valuation_reviews FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));