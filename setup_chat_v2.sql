-- ============================================================
-- KAMPÜS PAY — SOHBET V2: REHBERSİZ GİZLİLİK + ETKİLEŞİM PAKETİ
-- (Kampüs Kodu, RLS Kilidi, Grup Davet Kodu, Tepkiler,
--  Buluşma Kartı, Mekanlı Anket, Otomatik Flaş Fırsat Botu)
-- ============================================================

-- 1. Güvenli Rastgele Kod Üretici (O, 0, I, 1 hariç okunaklı karakterler)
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

-- 2. Profiles Tablosuna Kampüs Kodu & DM Gizlilik Ayarı Ekle
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS campus_code text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS dm_policy text NOT NULL DEFAULT 'channels_and_code';

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_dm_policy_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_dm_policy_check
  CHECK (dm_policy IN ('channels_and_code', 'code_only'));

-- Mevcut profillere benzersiz Kampüs Kodu ata
UPDATE public.profiles
SET campus_code = public.generate_short_code('KP-', 5)
WHERE campus_code IS NULL OR trim(campus_code) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_campus_code_upper
  ON public.profiles (upper(campus_code))
  WHERE campus_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_lower
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL AND trim(username) <> '';

-- Yeni profil oluşturulurken otomatik Kampüs Kodu üret
CREATE OR REPLACE FUNCTION public.ensure_profile_campus_code()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  candidate text;
BEGIN
  IF NEW.campus_code IS NULL OR trim(NEW.campus_code) = '' THEN
    LOOP
      candidate := public.generate_short_code('KP-', 5);
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.profiles WHERE upper(campus_code) = upper(candidate)
      );
    END LOOP;
    NEW.campus_code := candidate;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_campus_code ON public.profiles;
CREATE TRIGGER trg_profiles_campus_code
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.ensure_profile_campus_code();

-- 3. Chat Rooms Tablosuna Grup Davet Kodu Ekle
ALTER TABLE public.chat_rooms
  ADD COLUMN IF NOT EXISTS invite_code text;

UPDATE public.chat_rooms
SET invite_code = public.generate_short_code('KP', 4)
WHERE type = 'group' AND (invite_code IS NULL OR trim(invite_code) = '');

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_rooms_invite_code_upper
  ON public.chat_rooms (upper(invite_code))
  WHERE invite_code IS NOT NULL;

-- 4. Chat Messages: Yeni Mesaj Tipleri + Tepkiler + Etkileşimli Metadata
ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS reactions jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.chat_messages
  DROP CONSTRAINT IF EXISTS chat_messages_message_type_check;

ALTER TABLE public.chat_messages
  ADD CONSTRAINT chat_messages_message_type_check
  CHECK (message_type IN ('text', 'image', 'venue_share', 'meetup', 'poll', 'flash_deal'));

-- Mesaj önizleme trigger'ını yeni tiplerle güncelle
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
  ELSIF NEW.message_type = 'meetup' THEN
    preview := '☕ Buluşma: ' || COALESCE(NEW.metadata ->> 'venue_name', NEW.metadata ->> 'title', 'Plan');
  ELSIF NEW.message_type = 'poll' THEN
    preview := '📊 Anket: ' || left(COALESCE(NEW.metadata ->> 'question', NEW.content, ''), 80);
  ELSIF NEW.message_type = 'flash_deal' THEN
    preview := '🚨 Flaş Fırsat: ' || COALESCE(NEW.metadata ->> 'venue_name', '') || ' %' || COALESCE(NEW.metadata ->> 'rate', '');
  ELSE
    preview := left(COALESCE(NEW.content, ''), 120);
  END IF;

  UPDATE public.chat_rooms
  SET
    last_message_text = preview,
    last_message_at = NEW.created_at
  WHERE id = NEW.room_id;

  UPDATE public.chat_participants
  SET last_read_at = NEW.created_at
  WHERE room_id = NEW.room_id AND user_id = NEW.sender_id;

  RETURN NEW;
END;
$$;

-- 5. GİZLİLİK KİLİDİ (RLS): Kimse Tüm Öğrencileri Listeleyemez!
CREATE OR REPLACE FUNCTION public.shares_private_room_with(target_uid uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.chat_participants p1
    JOIN public.chat_participants p2 ON p1.room_id = p2.room_id
    JOIN public.chat_rooms r ON r.id = p1.room_id
    WHERE r.type IN ('direct', 'group')
      AND p1.user_id = auth.uid()
      AND p2.user_id = target_uid
  );
END;
$$;

DROP POLICY IF EXISTS "Profiles viewable by authenticated" ON public.profiles;
DROP POLICY IF EXISTS "Profiles private directory lock" ON public.profiles;
CREATE POLICY "Profiles private directory lock" ON public.profiles
  FOR SELECT USING (
    public.is_admin()
    OR id = auth.uid()
    OR public.shares_private_room_with(id)
  );

-- 6. Kanaldan / Profil Üzerinden DM Başlatma (Gizlilik Ayarına Saygılı!)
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
  target_policy text;
BEGIN
  IF current_uid IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Sadece doğrulanmış öğrenciler mesaj başlatabilir.';
  END IF;

  IF current_uid = other_user_id THEN
    RAISE EXCEPTION 'Kendinizle sohbet başlatamazsınız.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_blocks
    WHERE (blocker_id = current_uid AND blocked_id = other_user_id)
       OR (blocker_id = other_user_id AND blocked_id = current_uid)
  ) THEN
    RAISE EXCEPTION 'Bu kullanıcı ile mesajlaşma engellenmiş.';
  END IF;

  -- Mevcut DM odası varsa direkt döndür
  SELECT r.id INTO existing_room_id
  FROM public.chat_rooms r
  JOIN public.chat_participants p1 ON p1.room_id = r.id AND p1.user_id = current_uid
  JOIN public.chat_participants p2 ON p2.room_id = r.id AND p2.user_id = other_user_id
  WHERE r.type = 'direct'
  LIMIT 1;

  IF existing_room_id IS NOT NULL THEN
    RETURN existing_room_id;
  END IF;

  -- Hedef kullanıcının gizlilik politikasını kontrol et
  SELECT dm_policy INTO target_policy
  FROM public.profiles
  WHERE id = other_user_id;

  IF COALESCE(target_policy, 'channels_and_code') = 'code_only' THEN
    RAISE EXCEPTION 'Bu öğrenci yalnızca kendi Kampüs Kodu ile mesaj isteği kabul ediyor.';
  END IF;

  INSERT INTO public.chat_rooms (type, created_by, last_message_text, last_message_at)
  VALUES ('direct', current_uid, 'Mesaj isteği gönderildi', now())
  RETURNING id INTO new_room_id;

  INSERT INTO public.chat_participants (room_id, user_id, role, status)
  VALUES
    (new_room_id, current_uid, 'member', 'accepted'),
    (new_room_id, other_user_id, 'member', 'pending');

  RETURN new_room_id;
END;
$$;

-- 7. Kampüs Kodu veya Tam @KullanıcıAdı ile Güvenli DM Başlatma (Rehbersiz!)
CREATE OR REPLACE FUNCTION public.start_dm_by_code(p_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_uid uuid := auth.uid();
  cleaned text := trim(COALESCE(p_code, ''));
  normalized_user text := lower(ltrim(cleaned, '@'));
  target_uid uuid;
  existing_room_id uuid;
  new_room_id uuid;
BEGIN
  IF current_uid IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Sadece doğrulanmış öğrenciler mesaj başlatabilir.';
  END IF;

  IF length(cleaned) < 3 THEN
    RAISE EXCEPTION 'Lütfen geçerli bir Kampüs Kodu (Örn: KP-7H4K2) veya @kullanıcıadı girin.';
  END IF;

  SELECT id INTO target_uid
  FROM public.profiles
  WHERE is_verified = true
    AND (
      upper(campus_code) = upper(cleaned)
      OR (username IS NOT NULL AND trim(username) <> '' AND lower(username) = normalized_user)
    )
  LIMIT 1;

  IF target_uid IS NULL THEN
    RAISE EXCEPTION 'Bu koda veya kullanıcı adına ait doğrulanmış öğrenci bulunamadı.';
  END IF;

  IF target_uid = current_uid THEN
    RAISE EXCEPTION 'Kendi Kampüs Kodunuzla sohbet başlatamazsınız.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_blocks
    WHERE (blocker_id = current_uid AND blocked_id = target_uid)
       OR (blocker_id = target_uid AND blocked_id = current_uid)
  ) THEN
    RAISE EXCEPTION 'Bu kullanıcı ile mesajlaşma engellenmiş.';
  END IF;

  SELECT r.id INTO existing_room_id
  FROM public.chat_rooms r
  JOIN public.chat_participants p1 ON p1.room_id = r.id AND p1.user_id = current_uid
  JOIN public.chat_participants p2 ON p2.room_id = r.id AND p2.user_id = target_uid
  WHERE r.type = 'direct'
  LIMIT 1;

  IF existing_room_id IS NOT NULL THEN
    RETURN existing_room_id;
  END IF;

  INSERT INTO public.chat_rooms (type, created_by, last_message_text, last_message_at)
  VALUES ('direct', current_uid, 'Kampüs Kodu ile mesaj isteği gönderildi', now())
  RETURNING id INTO new_room_id;

  INSERT INTO public.chat_participants (room_id, user_id, role, status)
  VALUES
    (new_room_id, current_uid, 'member', 'accepted'),
    (new_room_id, target_uid, 'member', 'pending');

  RETURN new_room_id;
END;
$$;

-- 8. Grup Kurma (Otomatik 6 Haneli Davet Kodu ile) & Koda Katılma RPC'leri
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
  g_code text;
BEGIN
  IF current_uid IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Sadece doğrulanmış öğrenciler grup oluşturabilir.';
  END IF;

  IF trim(COALESCE(group_name, '')) = '' THEN
    RAISE EXCEPTION 'Grup adı zorunludur.';
  END IF;

  LOOP
    g_code := public.generate_short_code('KP', 4);
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.chat_rooms WHERE upper(invite_code) = upper(g_code)
    );
  END LOOP;

  INSERT INTO public.chat_rooms (type, name, description, icon, invite_code, created_by, last_message_text, last_message_at)
  VALUES (
    'group',
    trim(group_name),
    COALESCE(trim(group_description), ''),
    COALESCE(group_icon, '☕'),
    g_code,
    current_uid,
    'Grup oluşturuldu · Davet Kodu: ' || g_code,
    now()
  )
  RETURNING id INTO new_room_id;

  INSERT INTO public.chat_participants (room_id, user_id, role, status)
  VALUES (new_room_id, current_uid, 'admin', 'accepted');

  FOREACH m_id IN ARRAY member_ids LOOP
    IF m_id IS NOT NULL AND m_id <> current_uid AND public.shares_private_room_with(m_id) THEN
      INSERT INTO public.chat_participants (room_id, user_id, role, status)
      VALUES (new_room_id, m_id, 'member', 'accepted')
      ON CONFLICT (room_id, user_id) DO NOTHING;
    END IF;
  END LOOP;

  RETURN new_room_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_group_by_code(p_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_uid uuid := auth.uid();
  cleaned text := upper(trim(COALESCE(p_code, '')));
  target_room_id uuid;
BEGIN
  IF current_uid IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Sadece doğrulanmış öğrenciler gruba katılabilir.';
  END IF;

  SELECT id INTO target_room_id
  FROM public.chat_rooms
  WHERE type = 'group' AND upper(invite_code) = cleaned
  LIMIT 1;

  IF target_room_id IS NULL THEN
    RAISE EXCEPTION 'Bu davet koduna ait bir grup bulunamadı.';
  END IF;

  INSERT INTO public.chat_participants (room_id, user_id, role, status, last_read_at)
  VALUES (target_room_id, current_uid, 'member', 'accepted', now())
  ON CONFLICT (room_id, user_id) DO UPDATE SET status = 'accepted';

  RETURN target_room_id;
END;
$$;

-- 9. Emoji Tepkisi Ekle / Kaldır (Atomik RPC)
CREATE OR REPLACE FUNCTION public.toggle_message_reaction(p_message_id uuid, p_emoji text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid_str text := auth.uid()::text;
  msg_room uuid;
  curr_reactions jsonb;
  curr_list jsonb;
  new_list jsonb;
  updated_reactions jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Doğrulanmış öğrenci girişi gerekli.';
  END IF;

  SELECT room_id, COALESCE(reactions, '{}'::jsonb)
  INTO msg_room, curr_reactions
  FROM public.chat_messages
  WHERE id = p_message_id;

  IF msg_room IS NULL THEN
    RAISE EXCEPTION 'Mesaj bulunamadı.';
  END IF;

  IF NOT (public.is_room_member(msg_room) OR public.is_public_channel(msg_room)) THEN
    RAISE EXCEPTION 'Bu odaya erişim izniniz yok.';
  END IF;

  curr_list := COALESCE(curr_reactions -> p_emoji, '[]'::jsonb);

  IF curr_list ? uid_str THEN
    SELECT COALESCE(jsonb_agg(val), '[]'::jsonb)
    INTO new_list
    FROM jsonb_array_elements_text(curr_list) AS val
    WHERE val <> uid_str;
  ELSE
    new_list := curr_list || jsonb_build_array(uid_str);
  END IF;

  IF jsonb_array_length(new_list) = 0 THEN
    updated_reactions := curr_reactions - p_emoji;
  ELSE
    updated_reactions := jsonb_set(curr_reactions, ARRAY[p_emoji], new_list, true);
  END IF;

  UPDATE public.chat_messages
  SET reactions = updated_reactions
  WHERE id = p_message_id;

  RETURN updated_reactions;
END;
$$;

-- 10. Buluşma / Plan Kartına Katıl - Ayrıl ("Ben de Geliyorum" Atomik RPC)
CREATE OR REPLACE FUNCTION public.toggle_meetup_rsvp(p_message_id uuid, p_user_name text DEFAULT 'Öğrenci')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid_str text := auth.uid()::text;
  msg_room uuid;
  msg_type text;
  meta jsonb;
  attendees jsonb;
  max_ppl int;
  already_in boolean;
  new_attendees jsonb;
  updated_meta jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Doğrulanmış öğrenci girişi gerekli.';
  END IF;

  SELECT room_id, message_type, COALESCE(metadata, '{}'::jsonb)
  INTO msg_room, msg_type, meta
  FROM public.chat_messages
  WHERE id = p_message_id;

  IF msg_room IS NULL OR msg_type <> 'meetup' THEN
    RAISE EXCEPTION 'Buluşma kartı bulunamadı.';
  END IF;

  IF NOT (public.is_room_member(msg_room) OR public.is_public_channel(msg_room)) THEN
    RAISE EXCEPTION 'Bu odaya erişim izniniz yok.';
  END IF;

  attendees := COALESCE(meta -> 'attendees', '[]'::jsonb);
  max_ppl := COALESCE(NULLIF(meta ->> 'max_people', '')::int, 0);

  SELECT EXISTS (
    SELECT 1 FROM jsonb_array_elements(attendees) el
    WHERE el ->> 'id' = uid_str
  ) INTO already_in;

  IF already_in THEN
    SELECT COALESCE(jsonb_agg(el), '[]'::jsonb)
    INTO new_attendees
    FROM jsonb_array_elements(attendees) el
    WHERE el ->> 'id' <> uid_str;
  ELSE
    IF max_ppl > 0 AND jsonb_array_length(attendees) >= max_ppl THEN
      RAISE EXCEPTION 'Bu buluşma kontenjanı dolmuş (% kişi).', max_ppl;
    END IF;
    new_attendees := attendees || jsonb_build_array(
      jsonb_build_object('id', uid_str, 'name', COALESCE(NULLIF(trim(p_user_name), ''), 'Öğrenci'))
    );
  END IF;

  updated_meta := jsonb_set(meta, ARRAY['attendees'], new_attendees, true);

  UPDATE public.chat_messages
  SET metadata = updated_meta
  WHERE id = p_message_id;

  RETURN updated_meta;
END;
$$;

-- 11. Mekanlı Anket Oy Verme (Atomik RPC)
CREATE OR REPLACE FUNCTION public.vote_chat_poll(p_message_id uuid, p_option_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid_str text := auth.uid()::text;
  msg_room uuid;
  msg_type text;
  meta jsonb;
  opts jsonb;
  new_opts jsonb;
  updated_meta jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_verified_student() THEN
    RAISE EXCEPTION 'Doğrulanmış öğrenci girişi gerekli.';
  END IF;

  SELECT room_id, message_type, COALESCE(metadata, '{}'::jsonb)
  INTO msg_room, msg_type, meta
  FROM public.chat_messages
  WHERE id = p_message_id;

  IF msg_room IS NULL OR msg_type <> 'poll' THEN
    RAISE EXCEPTION 'Anket bulunamadı.';
  END IF;

  IF NOT (public.is_room_member(msg_room) OR public.is_public_channel(msg_room)) THEN
    RAISE EXCEPTION 'Bu odaya erişim izniniz yok.';
  END IF;

  opts := COALESCE(meta -> 'options', '[]'::jsonb);

  -- Önce kullanıcının diğer şıklardaki oylarını kaldır, seçilen şıkta varsa kaldır yoksa ekle
  SELECT COALESCE(
    jsonb_agg(
      CASE
        WHEN (opt ->> 'id') = p_option_id THEN
          CASE
            WHEN COALESCE(opt -> 'votes', '[]'::jsonb) ? uid_str THEN
              jsonb_set(
                opt,
                ARRAY['votes'],
                COALESCE(
                  (SELECT jsonb_agg(v) FROM jsonb_array_elements_text(COALESCE(opt -> 'votes', '[]'::jsonb)) v WHERE v <> uid_str),
                  '[]'::jsonb
                )
              )
            ELSE
              jsonb_set(
                opt,
                ARRAY['votes'],
                COALESCE(opt -> 'votes', '[]'::jsonb) || jsonb_build_array(uid_str)
              )
          END
        ELSE
          jsonb_set(
            opt,
            ARRAY['votes'],
            COALESCE(
              (SELECT jsonb_agg(v) FROM jsonb_array_elements_text(COALESCE(opt -> 'votes', '[]'::jsonb)) v WHERE v <> uid_str),
              '[]'::jsonb
            )
          )
      END
    ),
    '[]'::jsonb
  )
  INTO new_opts
  FROM jsonb_array_elements(opts) AS opt;

  updated_meta := jsonb_set(meta, ARRAY['options'], new_opts, true);

  UPDATE public.chat_messages
  SET metadata = updated_meta
  WHERE id = p_message_id;

  RETURN updated_meta;
END;
$$;

-- 12. 5 Canlı Kampüs Kanalını Garanti Altına Al
INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Fırsat Avcıları', 'Flaş indirimler anında buraya düşer! Kampüsteki en iyi fırsatları paylaş.', '🔥', true, '🚨 Yeni flaş indirimler burada anlık yayınlanır!'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Fırsat Avcıları');

INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Kahve & Ders Arkadaşı', 'Tek başına kafede oturmak istemeyenler! Plan yap, buluş, indirim kap.', '☕', true, 'Bugün kahveye veya kütüphaneye gelen var mı?'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Kahve & Ders Arkadaşı');

INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Ev Arkadaşı & 2. El', 'Bosna ve çevresi ev/oda arkadaşı ilanları, 2. el kitap ve eşya paylaşımı', '🏠', true, 'Ev arkadaşı veya 2. el eşya ilanını paylaşabilirsin.'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Ev Arkadaşı & 2. El');

INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Ders & Not Yardımlaşma', 'Vize-final notları, çıkmış sorular ve bölüm bazlı yardımlaşma', '📚', true, 'Sınav döneminde başarılar!'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Ders & Not Yardımlaşma');

INSERT INTO public.chat_rooms (type, name, description, icon, is_official, last_message_text)
SELECT 'channel', 'Etkinlik & Buluşma', 'Konser, spor, kulüp etkinlikleri ve akşam planları', '🎉', true, 'Hafta sonu planı olan var mı?'
WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE type = 'channel' AND name = 'Etkinlik & Buluşma');

-- 13. Flaş Kampanya Açıldığında Otomatik #Fırsat Avcıları Kanalına Kart Düşür!
CREATE OR REPLACE FUNCTION public.broadcast_flash_campaign_to_chat()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deals_room_id uuid;
  v_name text;
  v_cat text;
  v_img text;
  bot_sender uuid;
BEGIN
  SELECT id INTO deals_room_id
  FROM public.chat_rooms
  WHERE type = 'channel' AND name = 'Fırsat Avcıları'
  LIMIT 1;

  IF deals_room_id IS NULL THEN
    SELECT id INTO deals_room_id
    FROM public.chat_rooms
    WHERE type = 'channel'
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;

  IF deals_room_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT name, category, image_url INTO v_name, v_cat, v_img
  FROM public.venues
  WHERE id = NEW.venue_id
  LIMIT 1;

  bot_sender := COALESCE(auth.uid(), (SELECT id FROM auth.users ORDER BY created_at ASC LIMIT 1));
  IF bot_sender IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.chat_messages (
    room_id,
    sender_id,
    sender_name,
    content,
    message_type,
    venue_id,
    metadata
  )
  VALUES (
    deals_room_id,
    bot_sender,
    'Kampüs Pay Flaş Botu ⚡',
    COALESCE(v_name, 'Anlaşmalı Mekan') || ' için %' || NEW.rate || ' flaş indirim başladı: ' || NEW.title,
    'flash_deal',
    NEW.venue_id::text,
    jsonb_build_object(
      'campaign_id', NEW.id,
      'venue_id', NEW.venue_id,
      'venue_name', COALESCE(v_name, 'Anlaşmalı Mekan'),
      'venue_category', COALESCE(v_cat, 'Mekan'),
      'venue_image', v_img,
      'title', NEW.title,
      'rate', NEW.rate,
      'expires_at', NEW.expires_at
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_flash_campaign_to_chat ON public.flash_campaigns;
CREATE TRIGGER trg_flash_campaign_to_chat
  AFTER INSERT ON public.flash_campaigns
  FOR EACH ROW
  EXECUTE FUNCTION public.broadcast_flash_campaign_to_chat();

-- TAMAMLANDI.
