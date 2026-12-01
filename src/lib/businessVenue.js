import { supabase } from './supabase';

/**
 * Giriş yapmış işletme kullanıcısına ait mekanı (venue) güvenilir şekilde bulur.
 * Öncelik sırası:
 * 1. venues.owner_id = user.id (yeni eşleşme sütunu varsa)
 * 2. business_applications (onaylı) üzerinden business_name eşleşmesi
 * 3. user.user_metadata.full_name eşleşmesi (tam eşleşme -> ilike fallback)
 */
export const findBusinessVenue = async (user) => {
  if (!user) return null;

  // 1. Önce owner_id ile dene (sütun henüz eklenmemişse hata fırlatmadan devam eder)
  try {
    const { data: ownedVenue, error: ownerErr } = await supabase
      .from('venues')
      .select('*')
      .eq('owner_id', user.id)
      .limit(1)
      .maybeSingle();

    if (!ownerErr && ownedVenue) {
      return ownedVenue;
    }
  } catch (_) {
    // owner_id sütunu henüz yoksa fallback'e düş
  }

  // 2. Onaylı business_applications kaydından işletme adını çek
  const candidateNames = [];
  try {
    const { data: bizApp } = await supabase
      .from('business_applications')
      .select('business_name')
      .eq('user_id', user.id)
      .eq('status', 'onaylandi')
      .limit(1)
      .maybeSingle();

    if (bizApp?.business_name) {
      candidateNames.push(bizApp.business_name.trim());
    }
  } catch (_) {}

  // 3. user_metadata.full_name ekle
  if (user.user_metadata?.full_name) {
    const metaName = user.user_metadata.full_name.trim();
    if (metaName && !candidateNames.includes(metaName)) {
      candidateNames.push(metaName);
    }
  }

  // Aday isimlerle önce tam eşleşme (ilike exact), sonra kısmi eşleşme ara
  for (const name of candidateNames) {
    const { data: exactVenue } = await supabase
      .from('venues')
      .select('*')
      .ilike('name', name)
      .limit(1)
      .maybeSingle();

    if (exactVenue) return exactVenue;

    const { data: partialVenue } = await supabase
      .from('venues')
      .select('*')
      .ilike('name', `%${name}%`)
      .limit(1)
      .maybeSingle();

    if (partialVenue) return partialVenue;
  }

  return null;
};
