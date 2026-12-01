-- ============================================================
-- KAMPÜS PAY — İNDİRİM SİSTEMİ GÜNCELLEMESİ & QR/RLS YAMASI
-- ============================================================

-- 1. Temel yardımcı fonksiyonlar
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN auth.jwt() ->> 'email' = 'alperenklc55@gmail.com';
END;
$$;

CREATE OR REPLACE FUNCTION public.is_business()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN (auth.jwt() -> 'user_metadata' ->> 'role') = 'business';
END;
$$;

CREATE OR REPLACE FUNCTION public.get_auth_fullname()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN auth.jwt() -> 'user_metadata' ->> 'full_name';
END;
$$;

-- 2. discounts tablosuna fiyat bazlı indirim sütunları ekle
ALTER TABLE public.discounts
  ADD COLUMN IF NOT EXISTS discount_type text NOT NULL DEFAULT 'percentage',
  ADD COLUMN IF NOT EXISTS original_price numeric(10, 2),
  ADD COLUMN IF NOT EXISTS discounted_price numeric(10, 2);

-- 3. venues tablosuna güvenilir işletme-mekan eşleşmesi için owner_id ekle
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_venues_owner_id ON public.venues(owner_id);
CREATE INDEX IF NOT EXISTS idx_discounts_venue_active ON public.discounts(venue_id, is_active);

-- 4. RLS Politikaları (Sadece varlığı kesin olan sütunlarla)
DROP POLICY IF EXISTS "Admin or Business update venue" ON public.venues;
CREATE POLICY "Admin or Business update venue" ON public.venues
  FOR UPDATE USING (
    public.is_admin()
    OR (
      public.is_business() AND (
        owner_id = auth.uid()
        OR name ILIKE '%' || COALESCE(public.get_auth_fullname(), '') || '%'
      )
    )
  );

DROP POLICY IF EXISTS "Admin or Business insert discount" ON public.discounts;
CREATE POLICY "Admin or Business insert discount" ON public.discounts
  FOR INSERT WITH CHECK (
    public.is_admin()
    OR (
      public.is_business() AND EXISTS (
        SELECT 1 FROM public.venues v
        WHERE v.id = venue_id
          AND (
            v.owner_id = auth.uid()
            OR v.name ILIKE '%' || COALESCE(public.get_auth_fullname(), '') || '%'
          )
      )
    )
  );

DROP POLICY IF EXISTS "Admin or Business update discount" ON public.discounts;
CREATE POLICY "Admin or Business update discount" ON public.discounts
  FOR UPDATE USING (
    public.is_admin()
    OR (
      public.is_business() AND EXISTS (
        SELECT 1 FROM public.venues v
        WHERE v.id = venue_id
          AND (
            v.owner_id = auth.uid()
            OR v.name ILIKE '%' || COALESCE(public.get_auth_fullname(), '') || '%'
          )
      )
    )
  );

DROP POLICY IF EXISTS "Admin or Business delete discount" ON public.discounts;
CREATE POLICY "Admin or Business delete discount" ON public.discounts
  FOR DELETE USING (
    public.is_admin()
    OR (
      public.is_business() AND EXISTS (
        SELECT 1 FROM public.venues v
        WHERE v.id = venue_id
          AND (
            v.owner_id = auth.uid()
            OR v.name ILIKE '%' || COALESCE(public.get_auth_fullname(), '') || '%'
          )
      )
    )
  );

DROP POLICY IF EXISTS "Visits select" ON public.visits;
CREATE POLICY "Visits select" ON public.visits
  FOR SELECT USING (
    public.is_admin()
    OR user_id = auth.uid()
    OR (
      public.is_business() AND EXISTS (
        SELECT 1 FROM public.venues v
        WHERE v.id = venue_id
          AND (
            v.owner_id = auth.uid()
            OR v.name ILIKE '%' || COALESCE(public.get_auth_fullname(), '') || '%'
          )
      )
    )
  );

DROP POLICY IF EXISTS "Business update visit" ON public.visits;
CREATE POLICY "Business update visit" ON public.visits
  FOR UPDATE USING (
    public.is_admin()
    OR (
      public.is_business() AND EXISTS (
        SELECT 1 FROM public.venues v
        WHERE v.id = venue_id
          AND (
            v.owner_id = auth.uid()
            OR v.name ILIKE '%' || COALESCE(public.get_auth_fullname(), '') || '%'
          )
      )
    )
  );

DROP POLICY IF EXISTS "Student delete pending visit" ON public.visits;
CREATE POLICY "Student delete pending visit" ON public.visits
  FOR DELETE USING (
    public.is_admin()
    OR (user_id = auth.uid() AND status = 'bekliyor')
  );
