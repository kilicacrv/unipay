-- ============================================================
-- KAMPÜS PAY — İŞLETME PROFİLİ, LOGO & AYARLAR GÜNCELLEMESİ
-- ============================================================

-- 1. venues tablosuna eksik olabilecek profil sütunlarını ekle
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS contact_name text,
  ADD COLUMN IF NOT EXISTS website text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS hours text DEFAULT '09:00 - 23:00',
  ADD COLUMN IF NOT EXISTS google_maps_url text;

-- 2. İşletme logo & kapak görselleri için storage bucket ve RLS izinleri
INSERT INTO storage.buckets (id, name, public)
VALUES ('business-assets', 'business-assets', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('venue-images', 'venue-images', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public Access Business Assets" ON storage.objects;
CREATE POLICY "Public Access Business Assets" ON storage.objects
  FOR SELECT USING (bucket_id = 'business-assets');

DROP POLICY IF EXISTS "Admin/Business Assets Insert" ON storage.objects;
CREATE POLICY "Admin/Business Assets Insert" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'business-assets' AND (public.is_admin() OR public.is_business()));

DROP POLICY IF EXISTS "Admin/Business Assets Update" ON storage.objects;
CREATE POLICY "Admin/Business Assets Update" ON storage.objects
  FOR UPDATE USING (bucket_id = 'business-assets' AND (public.is_admin() OR public.is_business()));

DROP POLICY IF EXISTS "Admin/Business Assets Delete" ON storage.objects;
CREATE POLICY "Admin/Business Assets Delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'business-assets' AND (public.is_admin() OR public.is_business()));

-- 3. İşletmenin kendi mekanını güncelleyebilmesi için venues UPDATE politikasını garanti altına al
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
