-- ============================================================
-- KAMPÜS PAY — ÇOKLU İNDİRİM, ZORUNLU GÖRSEL & AÇIKLAMA YAMASI
-- ============================================================

-- 1. discounts tablosuna açıklama, görsel ve öne çıkarma sütunları
ALTER TABLE public.discounts
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;

-- 2. visits tablosuna seçilen indirim detaylarını kaydetmek için sütunlar
ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS discount_id text,
  ADD COLUMN IF NOT EXISTS discount_title text,
  ADD COLUMN IF NOT EXISTS discount_label text;

-- 3. İndirim görselleri için Storage Bucket & RLS kuralları
INSERT INTO storage.buckets (id, name, public)
VALUES ('discount-images', 'discount-images', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Discount images public read" ON storage.objects;
CREATE POLICY "Discount images public read" ON storage.objects
  FOR SELECT USING (bucket_id = 'discount-images');

DROP POLICY IF EXISTS "Discount images business insert" ON storage.objects;
CREATE POLICY "Discount images business insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'discount-images'
    AND (public.is_admin() OR public.is_business())
  );

DROP POLICY IF EXISTS "Discount images business update" ON storage.objects;
CREATE POLICY "Discount images business update" ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'discount-images'
    AND (public.is_admin() OR public.is_business())
  );

DROP POLICY IF EXISTS "Discount images business delete" ON storage.objects;
CREATE POLICY "Discount images business delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'discount-images'
    AND (public.is_admin() OR public.is_business())
  );
