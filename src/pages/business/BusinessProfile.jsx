import React, { useState, useEffect, useRef } from 'react';
import {
  Store,
  MapPin,
  Smartphone,
  AtSign,
  User,
  Save,
  Globe,
  Clock,
  Camera,
  Loader2,
  CheckCircle,
  AlertCircle,
  Navigation,
  Tag
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { findBusinessVenue } from '../../lib/businessVenue';

const CATEGORIES = [
  'Cafe',
  'Restoran',
  'Tatlı',
  'Giyim',
  'Eğlence',
  'Kişisel Bakım',
  'Teknoloji',
  'Kırtasiye',
  'Spor',
  'Market',
  'Eğitim'
];

const parseGoogleMapsCoords = (url) => {
  if (!url) return null;
  const patterns = [
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/,
    /\/place\/(-?\d+\.\d+),(-?\d+\.\d+)/,
    /ll=(-?\d+\.\d+),(-?\d+\.\d+)/
  ];
  for (const regex of patterns) {
    const match = url.match(regex);
    if (match) return { lat: parseFloat(match[1]), lng: parseFloat(match[2]) };
  }
  return null;
};

const compressLogoImage = (file) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1024;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Görsel işlenemedi.'));
        },
        'image/jpeg',
        0.86
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Görsel okunamadı.'));
    };
    img.src = url;
  });

const BusinessProfile = () => {
  const [loading, setLoading] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [initialFetch, setInitialFetch] = useState(true);
  const [venueId, setVenueId] = useState(null);
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', text: string }
  const fileInputRef = useRef(null);

  const [profile, setProfile] = useState({
    business_name: '',
    category: 'Cafe',
    branch: '',
    contact_name: '',
    phone: '',
    instagram: '',
    website: '',
    hours: '',
    google_maps_url: '',
    description: '',
    image_url: ''
  });

  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    setInitialFetch(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const venue = await findBusinessVenue(user);

      if (venue) {
        setVenueId(venue.id);
        setProfile({
          business_name: venue.name || '',
          category: venue.category || 'Cafe',
          branch: venue.address || '',
          contact_name: venue.contact_name || '',
          phone: venue.phone || '',
          instagram: venue.instagram || '',
          website: venue.website || '',
          hours: venue.hours || '',
          google_maps_url: venue.google_maps_url || '',
          description: venue.description || '',
          image_url: venue.image_url || ''
        });
      }
    } catch (err) {
      console.error('Profil yükleme hatası:', err);
    } finally {
      setInitialFetch(false);
    }
  };

  const uploadVenueLogo = async (file, vid) => {
    const compressed = await compressLogoImage(file);
    const filePath = `venues/logo-${vid}-${Date.now()}.jpg`;

    // Sırayla izinli bucket'ları dene: business-assets -> venue-images -> discount-images
    const buckets = ['business-assets', 'venue-images', 'discount-images'];
    let lastError = null;

    for (const bucket of buckets) {
      const { error } = await supabase.storage
        .from(bucket)
        .upload(filePath, compressed, { contentType: 'image/jpeg', upsert: true });
      if (!error) {
        const { data: { publicUrl } } = supabase.storage.from(bucket).getPublicUrl(filePath);
        return publicUrl;
      }
      lastError = error;
    }

    throw new Error('Logo yüklenemedi: ' + (lastError?.message || 'Depolama izni eksik.'));
  };

  const handleLogoChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!venueId) {
      setFeedback({ type: 'error', text: 'Mekan kaydınız bulunamadığı için logo yüklenemiyor.' });
      return;
    }

    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', text: 'Lütfen geçerli bir görsel dosyası seçin (JPG, PNG, WEBP).' });
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Görsel boyutu en fazla 10MB olmalıdır.' });
      return;
    }

    setUploadingLogo(true);
    setFeedback(null);
    try {
      const publicUrl = await uploadVenueLogo(file, venueId);

      const { error: dbErr } = await supabase
        .from('venues')
        .update({ image_url: publicUrl })
        .eq('id', venueId);

      if (dbErr) throw dbErr;

      setProfile((prev) => ({ ...prev, image_url: publicUrl }));
      setFeedback({ type: 'success', text: 'İşletme logosu/görseli başarıyla güncellendi!' });
    } catch (err) {
      console.error('Logo güncelleme hatası:', err);
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSave = async () => {
    if (!venueId) {
      setFeedback({ type: 'error', text: 'İşletme kaydı bulunamadı. Lütfen yöneticiyle iletişime geçin.' });
      return;
    }

    setLoading(true);
    setFeedback(null);
    try {
      const coords = parseGoogleMapsCoords(profile.google_maps_url);

      const coreUpdates = {
        category: profile.category,
        address: profile.branch.trim(),
        phone: profile.phone.trim(),
        instagram: profile.instagram.trim().replace(/^@/, ''),
        ...(profile.google_maps_url.trim() ? { google_maps_url: profile.google_maps_url.trim() } : { google_maps_url: null }),
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {})
      };

      const fullUpdates = {
        ...coreUpdates,
        contact_name: profile.contact_name.trim(),
        website: profile.website.trim(),
        hours: profile.hours.trim(),
        description: profile.description.trim()
      };

      let { error } = await supabase
        .from('venues')
        .update(fullUpdates)
        .eq('id', venueId);

      // Eğer contact_name / website / hours / description sütunları henüz eklenmemişse temel bilgileri kaydet
      if (
        error &&
        (error.message?.includes('contact_name') ||
          error.message?.includes('website') ||
          error.message?.includes('hours') ||
          error.message?.includes('description'))
      ) {
        const retry = await supabase
          .from('venues')
          .update(coreUpdates)
          .eq('id', venueId);
        if (retry.error) throw retry.error;

        setFeedback({
          type: 'success',
          text: 'Temel bilgiler (adres, telefon, Instagram, kategori, harita) kaydedildi. Yetkili adı/saatler/açıklama için setup_business_profile.sql dosyasını çalıştırın.'
        });
        return;
      }

      if (error) throw error;

      setFeedback({ type: 'success', text: 'İşletme profil bilgileriniz başarıyla güncellendi!' });
    } catch (err) {
      console.error('Profil kaydetme hatası:', err);
      setFeedback({ type: 'error', text: 'Güncelleme başarısız: ' + err.message });
    } finally {
      setLoading(false);
    }
  };

  if (initialFetch) {
    return (
      <div className="max-w-4xl mx-auto py-20 flex flex-col items-center opacity-40">
        <Loader2 className="animate-spin mb-3" size={36} />
        <p className="text-xs font-black uppercase tracking-widest text-slate-500">Profil Yükleniyor...</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto">
      <div className="mb-8 flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">İşletme Profili</h1>
          <p className="text-slate-500 font-medium text-sm">Logo, iletişim bilgileri, çalışma saatleri ve konum linkinizi güncelleyin.</p>
        </div>
        <button
          onClick={handleSave}
          disabled={loading || !venueId}
          className="bg-slate-900 text-white px-8 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 hover:bg-slate-800 transition-all shadow-lg active:scale-95 disabled:opacity-50"
        >
          {loading ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
          {loading ? 'Kaydediliyor...' : 'Kaydet'}
        </button>
      </div>

      {!venueId && (
        <div className="mb-6 bg-amber-50 border border-amber-200 rounded-2xl p-5 flex items-start gap-3 text-amber-900 text-sm font-medium">
          <AlertCircle size={20} className="text-amber-600 shrink-0 mt-0.5" />
          <span>Hesabınız henüz bir mekan kaydıyla eşleşmemiş. Profil düzenleyebilmek için yöneticiyle iletişime geçin.</span>
        </div>
      )}

      {feedback && (
        <div
          className={`mb-6 rounded-2xl p-4 flex items-start gap-3 text-sm font-bold border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle size={18} className="shrink-0 mt-0.5" />
          ) : (
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        {/* Left Column: Real Working Logo / Cover Upload */}
        <div className="md:col-span-1">
          <div className="bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm flex flex-col items-center text-center">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleLogoChange}
              className="hidden"
            />

            <button
              type="button"
              disabled={uploadingLogo || !venueId}
              onClick={() => fileInputRef.current?.click()}
              className="relative w-full max-w-[260px] min-h-[160px] bg-white rounded-[2rem] p-3 overflow-hidden flex items-center justify-center text-slate-300 mb-5 border-2 border-slate-200 hover:border-primary shadow-sm transition-all group disabled:opacity-60"
            >
              {profile.image_url ? (
                <img
                  src={profile.image_url}
                  alt={profile.business_name}
                  className="w-full h-auto max-h-[240px] object-contain mx-auto block rounded-2xl"
                />
              ) : (
                <Store size={48} />
              )}

              <div className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white gap-1">
                {uploadingLogo ? (
                  <Loader2 size={24} className="animate-spin" />
                ) : (
                  <>
                    <Camera size={22} />
                    <span className="text-[10px] font-black uppercase tracking-wider">Değiştir</span>
                  </>
                )}
              </div>

              {uploadingLogo && (
                <div className="absolute inset-0 bg-slate-900/60 flex items-center justify-center text-white">
                  <Loader2 size={28} className="animate-spin" />
                </div>
              )}
            </button>

            <button
              type="button"
              disabled={uploadingLogo || !venueId}
              onClick={() => fileInputRef.current?.click()}
              className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black uppercase tracking-widest hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {uploadingLogo ? 'Yükleniyor...' : profile.image_url ? 'Logoyu Değiştir' : 'Logo Yükle'}
            </button>

            <p className="text-[10px] text-slate-400 mt-4 font-medium leading-relaxed">
              Mekan kartlarında ve detay sayfasında görünecek logo veya kapak fotoğrafınızı seçin. (Maks. 10MB, otomatik optimize edilir)
            </p>
          </div>
        </div>

        {/* Right Column: Info Form */}
        <div className="md:col-span-2 space-y-6">
          <div className="bg-white p-6 sm:p-8 rounded-[2.5rem] border border-slate-200 shadow-sm space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">İşletme Adı</label>
                <div className="relative">
                  <Store className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="text"
                    value={profile.business_name}
                    className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-100 border-none font-bold text-slate-500 outline-none cursor-not-allowed"
                    readOnly
                    title="İşletme adı değişikliği için yönetici ile iletişime geçin"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Kategori</label>
                <div className="relative">
                  <Tag className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <select
                    value={profile.category}
                    onChange={(e) => setProfile({ ...profile, category: e.target.value })}
                    className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-bold text-slate-900 outline-none transition-all"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Adres / Şube</label>
              <div className="relative">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                <input
                  type="text"
                  placeholder="Örn: Bosna Hersek Mh. Osmanlı Cd. No:12"
                  value={profile.branch}
                  onChange={(e) => setProfile({ ...profile, branch: e.target.value })}
                  className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-bold text-slate-900 outline-none transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Google Maps Konum Linki</label>
              <div className="relative">
                <Navigation className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                <input
                  type="url"
                  placeholder="https://maps.app.goo.gl/... veya https://www.google.com/maps/..."
                  value={profile.google_maps_url}
                  onChange={(e) => setProfile({ ...profile, google_maps_url: e.target.value })}
                  className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-bold text-slate-900 outline-none transition-all"
                />
              </div>
              <p className="text-[10px] text-slate-400 font-medium mt-1.5 ml-1">
                Öğrenciler "Yol Tarifi" butonuna bastığında doğrudan bu konuma yönlendirilir.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Çalışma Saatleri</label>
                <div className="relative">
                  <Clock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="text"
                    placeholder="Örn: 09:00 - 23:30"
                    value={profile.hours}
                    onChange={(e) => setProfile({ ...profile, hours: e.target.value })}
                    className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-bold text-slate-900 outline-none transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Yetkili Adı</label>
                <div className="relative">
                  <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="text"
                    placeholder="Yetkili ad soyad"
                    value={profile.contact_name}
                    onChange={(e) => setProfile({ ...profile, contact_name: e.target.value })}
                    className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-bold text-slate-900 outline-none transition-all"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Telefon</label>
                <div className="relative">
                  <Smartphone className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="tel"
                    placeholder="05XX XXX XX XX"
                    value={profile.phone}
                    onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                    className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-bold text-slate-900 outline-none transition-all"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Instagram</label>
                <div className="relative">
                  <AtSign className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="text"
                    placeholder="kullaniciadi"
                    value={profile.instagram}
                    onChange={(e) => setProfile({ ...profile, instagram: e.target.value })}
                    className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-bold text-slate-900 outline-none transition-all"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Web Sitesi</label>
              <div className="relative">
                <Globe className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                <input
                  type="text"
                  placeholder="https://..."
                  value={profile.website}
                  onChange={(e) => setProfile({ ...profile, website: e.target.value })}
                  className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-bold text-slate-900 outline-none transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">İşletme Açıklaması</label>
              <textarea
                rows={4}
                placeholder="Öğrencilere mekanınızı kısaca tanıtın..."
                className="w-full p-5 rounded-3xl bg-slate-50 border border-slate-200/70 focus:ring-2 focus:ring-primary/30 font-medium text-slate-700 outline-none transition-all resize-none leading-relaxed"
                value={profile.description}
                onChange={(e) => setProfile({ ...profile, description: e.target.value })}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BusinessProfile;
