CREATE TABLE public.peer_sets (
  ticker text PRIMARY KEY,
  peers text[] NOT NULL,
  rationale text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.peer_sets TO service_role;
ALTER TABLE public.peer_sets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role manages peer sets" ON public.peer_sets FOR ALL TO service_role USING (true) WITH CHECK (true);
INSERT INTO public.peer_sets (ticker, peers, rationale) VALUES
 ('AAPL', ARRAY['MSFT','GOOGL','AMZN','META','NVDA'], 'Mega-cap platform tech'),
 ('MSFT', ARRAY['AAPL','GOOGL','AMZN','META','ORCL'], 'Mega-cap platform and enterprise software'),
 ('GOOGL', ARRAY['META','MSFT','AMZN','AAPL'], 'Mega-cap platform tech and digital advertising'),
 ('AMZN', ARRAY['MSFT','GOOGL','WMT','COST','META'], 'Mega-cap cloud platforms and large-scale retail'),
 ('META', ARRAY['GOOGL','MSFT','AMZN','AAPL'], 'Mega-cap platform tech and digital advertising'),
 ('NVDA', ARRAY['AMD','AVGO','TSM','QCOM','INTC','MRVL'], 'Large-cap semiconductor designers and manufacturers');