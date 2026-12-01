-- ============================================================
-- KAMPÜS PAY — WHATSAPP TARZI KAMPÜS SOHBET & PROFIL ALTYAPISI
-- (Faz 3: Profiller, Kanallar, Gruplar, Birebir DM, Moderasyon)
-- ============================================================

-- 0. Admin kontrol fonksiyonunu garanti altına al
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN auth.jwt() ->> 'email' = 'alperenklc55@gmail.com';
END;
$$;

-- 1. Genel Öğrenci Profilleri Tablosu (Sohbet + Keşfet ortak kullanım)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT 'Öğrenci',
  username text,
  university text DEFAULT 'Selçuk Üniversitesi',
  department text,
  bio text,
  avatar_url text,
  role text NOT NULL DEFAULT 'student',
  is_verified boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now() NOT NULL
);

-- Mevcut auth.users kayıtlarını profiles tablosuna aktar
INSERT INTO public.profiles (id, full_name, university, role, is_verified)
SELECT
  u.id,
  COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1), 'Öğrenci'),
  COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'university'), ''), 'Selçuk Üniversitesi'),
  COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'role'), ''), 'student'),
  EXISTS (
    SELECT 1 FROM public.applications a
    WHERE (a.auth_id = u.id OR a.email = u.email) AND a.status = 'onaylandi'
  )
FROM auth.users u
ON CONFLICT (id) DO UPDATE SET
  full_name = EXCLUDED.full_name,
  university = COALESCE(public.profiles.university, EXCLUDED.university),
  is_verified = (public.profiles.is_verified OR EXCLUDED.is_verified);

-- Yeni kullanıcı kaydolduğunda veya güncellendiğinde profiles'ı otomatik senkronize et
CREATE OR REPLACE FUNCTION public.sync_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, university, role)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), split_part(NEW.email, '@', 1), 'Öğrenci'),
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'university'), ''), 'Selçuk Üniversitesi'),
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'role'), ''), 'student')
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), public.profiles.full_name),
    university = COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'university'), ''), public.profiles.university);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_sync_profile ON auth.users;
CREATE TRIGGER on_auth_user_sync_profile
  AFTER INSERT OR UPDATE OF raw_user_meta_data ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_user_profile();

-- Öğrenci başvurusu onaylandığında profiles.is_verified'ı güncelle
CREATE OR REPLACE FUNCTION public.sync_application_verified()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'onaylandi' AND NEW.auth_id IS NOT NULL THEN
    UPDATE public.profiles SET is_verified = true WHERE id = NEW.auth_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_application_verified ON public.applications;
CREATE TRIGGER on_application_verified
  AFTER INSERT OR UPDATE OF status ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_application_verified();

-- 2. Sohbet Tabloları
CREATE TABLE IF NOT EXISTS public.chat_rooms (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('direct', 'group', 'channel')),
  name text,
  description text,
  icon text DEFAULT '💬',
  avatar_url text,
  is_official boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_message_text text,
  last_message_at timestamptz DEFAULT now() NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.chat_participants (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id uuid REFERENCES public.chat_rooms(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  status text NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted', 'pending', 'rejected')),
  last_read_at timestamptz DEFAULT now() NOT NULL,
  joined_at timestamptz DEFAULT now() NOT NULL,
  UNIQUE (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id uuid REFERENCES public.chat_rooms(id) ON DELETE CASCADE NOT NULL,
  sender_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  sender_name text NOT NULL DEFAULT 'Öğrenci',
  content text,
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'venue_share')),
  media_url text,
  venue_id text,
  venue_snapshot jsonb,
  reply_to_id uuid REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  reply_preview jsonb,
  created_at timestamptz DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  blocked_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS public.chat_reports (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  message_id uuid REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  room_id uuid REFERENCES public.chat_rooms(id) ON DELETE CASCADE,
  reporter_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  reported_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  message_snapshot text,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor', 'incelendi', 'islem_yapildi')),
  created_at timestamptz DEFAULT now() NOT NULL
);

-- İndeksler
CREATE INDEX IF NOT EXISTS idx_chat_rooms_last_msg ON public.chat_rooms(last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_participants_user ON public.chat_participants(user_id, room_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_room_created ON public.chat_messages(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_reports_status ON public.chat_reports(status, created_at DESC);

-- 3. Yardımcı Güvenlik Fonksiyonları (RLS recursion önleyici SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.is_verified_student()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  IF public.is_admin() THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.applications a
    WHERE (a.auth_id = auth.uid() OR a.email = (auth.jwt() ->> 'email'))
      AND a.status = 'onaylandi'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_room_member(p_room_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.chat_participants
    WHERE room_id = p_room_id
      AND user_id = auth.uid()
      AND status IN ('accepted', 'pending')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_public_channel(p_room_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.chat_rooms
    WHERE id = p_room_id AND type = 'channel'
  );
END;
$$;

-- 4. Yeni mesaj eklendiğinde chat_rooms.last_message bilgilerini otomatik güncelle
CREATE OR REPLACE FUNCTION public.update_room_last_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  preview text;
BEGIN
  IF NEW.message_type = 'image' THEN
    preview := '📷 Fotoğraf';
  ELSIF NEW.message_type = 'venue_share' THEN
    preview := '📍 ' || COALESCE(NEW.venue_snapshot ->> 'name', 'Mekan Paylaşımı');
  ELSE
    preview := left(COALESCE(NEW.content, ''), 120);
  END IF;

  UPDATE public.chat_rooms
  SET
    last_message_text = preview,
    last_message_at = NEW.created_at
  WHERE id = NEW.room_id;

  -- Gönderenin kendi last_read_at bilgisini de güncelle
  UPDATE public.chat_participants
  SET last_read_at = NEW.created_at
  WHERE room_id = NEW.room_id AND user_id = NEW.sender_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_chat_message_inserted ON public.chat_messages;
CREATE TRIGGER on_chat_message_inserted
  AFTER INSERT ON public.chat_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.update_room_last_message();

-- 5. Birebir DM Odası Bulma / Oluşturma (Atomik RPC)
CREATE OR REPLACE FUNCTION public.get_or_create_direct_room(other_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_uid uuid := auth.uid();
  existing_room_id uuid;
  new_room_id uuid;
BEGIN
  IF current_uid IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Sadece doğrulanmış öğrenciler mesaj başlatabilir.';
  END IF;

  IF current_uid = other_user_id THEN
    RAISE EXCEPTION 'Kendinizle sohbet başlatamazsınız.';
  END IF;

  -- Engel kontrolü
  IF EXISTS (
    SELECT 1 FROM public.user_blocks
    WHERE (blocker_id = current_uid AND blocked_id = other_user_id)
       OR (blocker_id = other_user_id AND blocked_id = current_uid)
  ) THEN
    RAISE EXCEPTION 'Bu kullanıcı ile mesajlaşma engellenmiş.';
  END IF;

  -- Mevcut DM odası var mı?
  SELECT r.id INTO existing_room_id
  FROM public.chat_rooms r
  JOIN public.chat_participants p1 ON p1.room_id = r.id AND p1.user_id = current_uid
  JOIN public.chat_participants p2 ON p2.room_id = r.id AND p2.user_id = other_user_id
  WHERE r.type = 'direct'
  LIMIT 1;

  IF existing_room_id IS NOT NULL THEN
    -- Eğer daha önce reddedilmişse tekrar pending yapma, mevcut odayı döndür
    RETURN existing_room_id;
  END IF;

  -- Yeni DM odası oluştur
  INSERT INTO public.chat_rooms (type, created_by, last_message_text, last_message_at)
  VALUES ('direct', current_uid, 'Sohbet başlatıldı', now())
  RETURNING id INTO new_room_id;

  INSERT INTO public.chat_participants (room_id, user_id, role, status)
  VALUES
    (new_room_id, current_uid, 'member', 'accepted'),
    (new_room_id, other_user_id, 'member', 'pending');

  RETURN new_room_id;
END;
$$;

-- 6. Grup Sohbeti Oluşturma (Atomik RPC)
CREATE OR REPLACE FUNCTION public.create_group_room(
  group_name text,
  group_description text DEFAULT '',
  group_icon text DEFAULT '☕',
  member_ids uuid[] DEFAULT ARRAY[]::uuid[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_uid uuid := auth.uid();
  new_room_id uuid;
  m_id uuid;
BEGIN
  IF current_uid IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Sadece doğrulanmış öğrenciler grup oluşturabilir.';
  END IF;

  IF trim(COALESCE(group_name, '')) = '' THEN
    RAISE EXCEPTION 'Grup adı zorunludur.';
  END IF;

  INSERT INTO public.chat_rooms (type, name, description, icon, created_by, last_message_text, last_message_at)
  VALUES ('group', trim(group_name), COALESCE(trim(group_description), ''), COALESCE(group_icon, '☕'), current_uid, 'Grup oluşturuldu', now())
  RETURNING id INTO new_room_id;

  INSERT INTO public.chat_participants (room_id, user_id, role, status)
  VALUES (new_room_id, current_uid, 'admin', 'accepted');

  FOREACH m_id IN ARRAY member_ids LOOP
    IF m_id IS NOT NULL AND m_id <> current_uid THEN
      INSERT INTO public.chat_participants (room_id, user_id, role, status)
      VALUES (new_room_id, m_id, 'member', 'accepted')
      ON CONFLICT (room_id, user_id) DO NOTHING;
    END IF;
  END LOOP;

  RETURN new_room_id;
END;
$$;

-- 7. RLS Aktivasyonu & Politikalar
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reports ENABLE ROW LEVEL SECURITY;

-- [profiles]
DROP POLICY IF EXISTS "Profiles viewable by authenticated" ON public.profiles;
CREATE POLICY "Profiles viewable by authenticated" ON public.profiles
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile" ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid() OR public.is_admin());

-- [chat_rooms]
DROP POLICY IF EXISTS "Rooms viewable by members or channels" ON public.chat_rooms;
CREATE POLICY "Rooms viewable by members or channels" ON public.chat_rooms
  FOR SELECT USING (
    public.is_admin()
    OR (public.is_verified_student() AND (type = 'channel' OR public.is_room_member(id)))
  );

DROP POLICY IF EXISTS "Verified students create rooms" ON public.chat_rooms;
CREATE POLICY "Verified students create rooms" ON public.chat_rooms
  FOR INSERT WITH CHECK (public.is_verified_student());

DROP POLICY IF EXISTS "Admins or creator update room" ON public.chat_rooms;
CREATE POLICY "Admins or creator update room" ON public.chat_rooms
  FOR UPDATE USING (public.is_admin() OR created_by = auth.uid());

DROP POLICY IF EXISTS "Admins delete room" ON public.chat_rooms;
CREATE POLICY "Admins delete room" ON public.chat_rooms
  FOR DELETE USING (public.is_admin());

-- [chat_participants]
DROP POLICY IF EXISTS "Participants viewable by room members" ON public.chat_participants;
CREATE POLICY "Participants viewable by room members" ON public.chat_participants
  FOR SELECT USING (
    public.is_admin()
    OR user_id = auth.uid()
    OR public.is_room_member(room_id)
    OR public.is_public_channel(room_id)
  );

DROP POLICY IF EXISTS "Users join public channels" ON public.chat_participants;
CREATE POLICY "Users join public channels" ON public.chat_participants
  FOR INSERT WITH CHECK (
    public.is_admin()
    OR (public.is_verified_student() AND user_id = auth.uid() AND public.is_public_channel(room_id))
  );

DROP POLICY IF EXISTS "Users update own participant status" ON public.chat_participants;
CREATE POLICY "Users update own participant status" ON public.chat_participants
  FOR UPDATE USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Users leave room" ON public.chat_participants;
CREATE POLICY "Users leave room" ON public.chat_participants
  FOR DELETE USING (user_id = auth.uid() OR public.is_admin());

-- [chat_messages]
DROP POLICY IF EXISTS "Messages viewable by room members" ON public.chat_messages;
CREATE POLICY "Messages viewable by room members" ON public.chat_messages
  FOR SELECT USING (
    public.is_admin()
    OR (
      public.is_verified_student()
      AND (public.is_room_member(room_id) OR public.is_public_channel(room_id))
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks b
        WHERE b.blocker_id = auth.uid() AND b.blocked_id = sender_id
      )
    )
  );

DROP POLICY IF EXISTS "Verified students send messages" ON public.chat_messages;
CREATE POLICY "Verified students send messages" ON public.chat_messages
  FOR INSERT WITH CHECK (
    sender_id = auth.uid()
    AND public.is_verified_student()
    AND (public.is_room_member(room_id) OR public.is_public_channel(room_id))
  );

DROP POLICY IF EXISTS "Sender or admin delete messages" ON public.chat_messages;
CREATE POLICY "Sender or admin delete messages" ON public.chat_messages
  FOR DELETE USING (sender_id = auth.uid() OR public.is_admin());

-- [user_blocks]
DROP POLICY IF EXISTS "Users manage own blocks" ON public.user_blocks;
CREATE POLICY "Users manage own blocks" ON public.user_blocks
  FOR ALL USING (blocker_id = auth.uid() OR public.is_admin());

-- [chat_reports]
DROP POLICY IF EXISTS "Verified students create report" ON public.chat_reports;
CREATE POLICY "Verified students create report" ON public.chat_reports
  FOR INSERT WITH CHECK (reporter_id = auth.uid() AND public.is_verified_student());

DROP POLICY IF EXISTS "Admin manage reports" ON public.chat_reports;
CREATE POLICY "Admin manage reports" ON public.chat_reports
  FOR ALL USING (public.is_admin());

-- 8. Storage Bucket (chat-media)
INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-media', 'chat-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Chat media readable by authenticated" ON storage.objects;
CREATE POLICY "Chat media readable by authenticated" ON storage.objects
  FOR SELECT USING (bucket_id = 'chat-media' AND auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Chat media uploadable by verified students" ON storage.objects;
CREATE POLICY "Chat media uploadable by verified students" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'chat-media' AND public.is_verified_student());

DROP POLICY IF EXISTS "Chat media deletable by owner or admin" ON storage.objects;
CREATE POLICY "Chat media deletable by owner or admin" ON storage.objects
  FOR DELETE USING (bucket_id = 'chat-media' AND (auth.uid() = owner OR public.is_admin()));

-- 9. Supabase Realtime Yayınını Aktifleştir
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'chat_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_rooms;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'chat_participants'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_participants;
  END IF;
END $$;

-- 10. Varsayılan Resmi Kampüs Kanalları (İlk Günden Aktiflik İçin)
INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Genel Kampüs Sohbeti', 'Selçuk ve Bosna çevresindeki tüm öğrencilerin ortak buluşma noktası', '🎓', true, 'Kampüs Pay sohbetine hoş geldiniz!'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Genel Kampüs Sohbeti');

INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Bosna Kafe & Mekan Önerileri', 'En iyi indirimli kahveciler, çalışma mekanları ve lezzet önerileri', '☕', true, 'Bugün hangi mekandasınız?'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Bosna Kafe & Mekan Önerileri');

INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Etkinlik & Buluşma', 'Kahve buluşmaları, konser, spor ve kulüp etkinlikleri', '🎉', true, 'Hafta sonu planı olan var mı?'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Etkinlik & Buluşma');

INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Ders & Not Yardımlaşma', 'Vize-final notları, kütüphane çalışma arkadaşları ve bölüm soruları', '📚', true, 'Sınav döneminde başarılar!'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Ders & Not Yardımlaşma');

-- TAMAMLANDI.
