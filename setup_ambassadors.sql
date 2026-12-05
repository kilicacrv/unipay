-- ============================================================
-- KAMPÜS PAY — KAMPÜS ELÇİSİ & NAKİT ÖDÜL SİSTEMİ
-- Anlaşma Başı: 500 ₺ + 20 Farklı Öğrenci QR Bonusu: 1.000 ₺
-- Toplam İşletme Başı Ödül: 1.500 ₺ Nakit
-- ============================================================

-- 1. Yardımcı Kısa Kod Üretici (setup_chat_v2.sql çalışmadıysa bile hazır olsun)
CREATE OR REPLACE FUNCTION public.generate_short_code(prefix text, len int DEFAULT 5)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text := prefix;
  i int;
BEGIN
  FOR i IN 1..len LOOP
    result := result || substr(chars, floor(random() * length(chars) + 1)::int, 1);
  END LOOP;
  RETURN result;
END;
$$;

-- 2. Profiles Tablosuna Elçi & IBAN Alanları Ekle
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS campus_code text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS iban text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS iban_holder_name text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_ambassador boolean NOT NULL DEFAULT false;

UPDATE public.profiles
SET campus_code = public.generate_short_code('KP-', 5)
WHERE campus_code IS NULL OR trim(campus_code) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_campus_code_upper
  ON public.profiles (upper(campus_code))
  WHERE campus_code IS NOT NULL;

-- 3. Business Applications & Venues Tablolarına Elçi Referans Alanları Ekle
ALTER TABLE public.business_applications
  ADD COLUMN IF NOT EXISTS ambassador_code text;

ALTER TABLE public.business_applications
  ADD COLUMN IF NOT EXISTS ambassador_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.business_applications
  ADD COLUMN IF NOT EXISTS category text DEFAULT 'Cafe';

ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS ambassador_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS ambassador_code text;

-- 4. Ana Takip Tablosu: ambassador_referrals
CREATE TABLE IF NOT EXISTS public.ambassador_referrals (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  ambassador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ambassador_code text NOT NULL,
  ambassador_name text NOT NULL DEFAULT 'Kampüs Elçisi',
  business_name text NOT NULL,
  category text NOT NULL DEFAULT 'Cafe',
  contact_name text,
  phone text,
  instagram text,
  address text,
  proposed_discount text,
  notes text,
  application_id text,
  venue_id text,
  status text NOT NULL DEFAULT 'bekliyor'
    CHECK (status IN ('bekliyor', 'gorusuluyor', 'anlasildi', 'reddedildi')),
  deal_reward_amount integer NOT NULL DEFAULT 500,
  deal_reward_status text NOT NULL DEFAULT 'kilitli'
    CHECK (deal_reward_status IN ('kilitli', 'hak_edildi', 'odendi')),
  deal_reward_paid_at timestamptz,
  unique_qr_target integer NOT NULL DEFAULT 20,
  unique_qr_count integer NOT NULL DEFAULT 0,
  bonus_reward_amount integer NOT NULL DEFAULT 1000,
  bonus_reward_status text NOT NULL DEFAULT 'kilitli'
    CHECK (bonus_reward_status IN ('kilitli', 'hak_edildi', 'odendi')),
  bonus_reward_paid_at timestamptz,
  admin_note text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ambassador_referrals_ambassador
  ON public.ambassador_referrals(ambassador_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ambassador_referrals_venue
  ON public.ambassador_referrals(venue_id);

CREATE INDEX IF NOT EXISTS idx_ambassador_referrals_status
  ON public.ambassador_referrals(status, created_at DESC);

-- 5. RLS Politikaları
ALTER TABLE public.ambassador_referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Ambassadors view own referrals" ON public.ambassador_referrals;
CREATE POLICY "Ambassadors view own referrals" ON public.ambassador_referrals
  FOR SELECT USING (
    ambassador_id = auth.uid() OR public.is_admin()
  );

DROP POLICY IF EXISTS "Verified students insert own referrals" ON public.ambassador_referrals;
CREATE POLICY "Verified students insert own referrals" ON public.ambassador_referrals
  FOR INSERT WITH CHECK (
    ambassador_id = auth.uid()
    AND (public.is_verified_student() OR public.is_admin())
  );

DROP POLICY IF EXISTS "Admin manages all referrals" ON public.ambassador_referrals;
CREATE POLICY "Admin manages all referrals" ON public.ambassador_referrals
  FOR UPDATE USING (public.is_admin());

DROP POLICY IF EXISTS "Admin deletes referrals" ON public.ambassador_referrals;
CREATE POLICY "Admin deletes referrals" ON public.ambassador_referrals
  FOR DELETE USING (public.is_admin());

-- 6. İşletme Başvuru Formu için Güvenli Referanslı Kayıt RPC'si (Giriş Yapmamış İşletmeler İçin)
CREATE OR REPLACE FUNCTION public.submit_business_application_with_ref(
  p_business_name text,
  p_contact_name text,
  p_phone text,
  p_instagram text DEFAULT NULL,
  p_category text DEFAULT 'Cafe',
  p_ref_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cleaned_ref text := trim(COALESCE(p_ref_code, ''));
  norm_user text := lower(ltrim(cleaned_ref, '@'));
  amb_id uuid := NULL;
  amb_code text := NULL;
  amb_name text := NULL;
  new_app_id text;
BEGIN
  IF trim(COALESCE(p_business_name, '')) = '' OR trim(COALESCE(p_contact_name, '')) = '' OR trim(COALESCE(p_phone, '')) = '' THEN
    RAISE EXCEPTION 'İşletme adı, yetkili adı ve telefon alanları zorunludur.';
  END IF;

  -- Referans kodu girildiyse ilgili elçiyi bul (profil listesini ifşa etmeden)
  IF length(cleaned_ref) >= 3 THEN
    SELECT id, campus_code, full_name
    INTO amb_id, amb_code, amb_name
    FROM public.profiles
    WHERE is_verified = true
      AND (
        upper(campus_code) = upper(cleaned_ref)
        OR (username IS NOT NULL AND trim(username) <> '' AND lower(username) = norm_user)
      )
    LIMIT 1;
  END IF;

  INSERT INTO public.business_applications (
    business_name,
    contact_name,
    phone,
    instagram,
    category,
    ambassador_code,
    ambassador_user_id,
    status
  )
  VALUES (
    trim(p_business_name),
    trim(p_contact_name),
    trim(p_phone),
    NULLIF(trim(COALESCE(p_instagram, '')), ''),
    COALESCE(NULLIF(trim(COALESCE(p_category, '')), ''), 'Cafe'),
    COALESCE(amb_code, NULLIF(upper(cleaned_ref), '')),
    amb_id,
    'bekliyor'
  )
  RETURNING id::text INTO new_app_id;

  -- Geçerli bir Kampüs Elçisi eşleştiyse elçi takip kartını otomatik aç
  IF amb_id IS NOT NULL THEN
    UPDATE public.profiles SET is_ambassador = true WHERE id = amb_id;

    INSERT INTO public.ambassador_referrals (
      ambassador_id,
      ambassador_code,
      ambassador_name,
      business_name,
      category,
      contact_name,
      phone,
      instagram,
      application_id,
      status
    )
    VALUES (
      amb_id,
      COALESCE(amb_code, upper(cleaned_ref)),
      COALESCE(amb_name, 'Kampüs Elçisi'),
      trim(p_business_name),
      COALESCE(NULLIF(trim(COALESCE(p_category, '')), ''), 'Cafe'),
      trim(p_contact_name),
      trim(p_phone),
      NULLIF(trim(COALESCE(p_instagram, '')), ''),
      new_app_id,
      'bekliyor'
    );
  END IF;

  RETURN jsonb_build_object(
    'application_id', new_app_id,
    'ambassador_matched', amb_id IS NOT NULL
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_business_application_with_ref(text, text, text, text, text, text) TO anon, authenticated;

-- 7. OTOMATİK 20 FARKLI ÖĞRENCİ QR SAYACI & +1.000 ₺ BONUS TETİKLEYİCİSİ
CREATE OR REPLACE FUNCTION public.recalculate_venue_ambassador_qr(p_venue_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uniq_cnt integer := 0;
BEGIN
  IF p_venue_id IS NULL OR trim(p_venue_id) = '' THEN
    RETURN 0;
  END IF;

  -- Aynı öğrencinin tekrar tekrar okutmasını engeller: Sadece FARKLI (DISTINCT) onaylı öğrenciler sayılır!
  SELECT COUNT(DISTINCT COALESCE(v.user_id, v.student_id))::integer
  INTO uniq_cnt
  FROM public.visits v
  WHERE v.status = 'onaylandi'
    AND (v.venue_id::text = p_venue_id OR v.business_id::text = p_venue_id);

  UPDATE public.ambassador_referrals
  SET
    unique_qr_count = uniq_cnt,
    bonus_reward_status = CASE
      WHEN bonus_reward_status = 'odendi' THEN 'odendi'
      WHEN status = 'anlasildi' AND uniq_cnt >= unique_qr_target THEN 'hak_edildi'
      ELSE 'kilitli'
    END
  WHERE venue_id = p_venue_id
    AND status = 'anlasildi';

  RETURN uniq_cnt;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_visits_sync_ambassador_qr()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_vid text;
BEGIN
  target_vid := COALESCE(NEW.venue_id::text, NEW.business_id::text);
  IF NEW.status = 'onaylandi' AND target_vid IS NOT NULL THEN
    PERFORM public.recalculate_venue_ambassador_qr(target_vid);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_visit_approved_sync_ambassador ON public.visits;
CREATE TRIGGER on_visit_approved_sync_ambassador
  AFTER INSERT OR UPDATE OF status ON public.visits
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_visits_sync_ambassador_qr();

-- 8. Admin İçin Tüm Anlaşmalı Elçi Sayaçlarını Yeniden Hesaplama RPC'si
CREATE OR REPLACE FUNCTION public.recalculate_all_ambassador_qr()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
  updated_rows integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Yetkisiz işlem.';
  END IF;

  FOR rec IN
    SELECT DISTINCT venue_id
    FROM public.ambassador_referrals
    WHERE status = 'anlasildi' AND venue_id IS NOT NULL
  LOOP
    PERFORM public.recalculate_venue_ambassador_qr(rec.venue_id);
    updated_rows := updated_rows + 1;
  END LOOP;

  RETURN updated_rows;
END;
$$;

-- TAMAMLANDI.
