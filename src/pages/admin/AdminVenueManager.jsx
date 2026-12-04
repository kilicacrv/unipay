import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Store,
  Tag,
  Zap,
  History,
  Camera,
  Save,
  Loader2,
  CheckCircle,
  AlertCircle,
  Star,
  Plus,
  Trash2,
  Edit3,
  ExternalLink,
  Download,
  Printer,
  Clock,
  MapPin,
  Percent,
  Banknote,
  ArrowRight,
  ImagePlus,
  X,
  MessageSquare,
  Users
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { supabase } from '../../lib/supabase';
import {
  calculateSavingsPercent,
  formatTRY,
  isPriceDiscount,
  getDiscountRate
} from '../../lib/discountFormat';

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

const parseGoogleMapsLink = (url) => {
  if (!url) return null;
  const patterns = [
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/,
    /\/place\/(-?\d+\.\d+),(-?\d+\.\d+)/,
    /ll=(-?\d+\.\d+),(-?\d+\.\d+)/
  ];
  for (const r of patterns) {
    const m = url.match(r);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
  }
  return null;
};

const compressImage = (file, maxDim = 1200) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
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
        (blob) => (blob ? resolve(blob) : reject(new Error('Görsel işlenemedi.'))),
        'image/jpeg',
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Görsel okunamadı.'));
    };
    img.src = url;
  });

const uploadToBestBucket = async (file, folderPath, preferredBuckets) => {
  const compressed = await compressImage(file);
  let lastErr = null;
  for (const bucket of preferredBuckets) {
    const { error } = await supabase.storage
      .from(bucket)
      .upload(folderPath, compressed, { contentType: 'image/jpeg', upsert: true });
    if (!error) {
      const { data: { publicUrl } } = supabase.storage.from(bucket).getPublicUrl(folderPath);
      return publicUrl;
    }
    lastErr = error;
  }
  throw new Error('Görsel yüklenemedi: ' + (lastErr?.message || 'Storage izni eksik.'));
};

const INITIAL_DISCOUNT_FORM = {
  title: '',
  description: '',
  discount_type: 'percentage',
  rate: '',
  original_price: '',
  discounted_price: '',
  is_active: true,
  is_featured: false
};

const AdminVenueManager = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('profile'); // 'profile' | 'discounts' | 'qr_flash' | 'activity'
  const [feedback, setFeedback] = useState(null);

  const [venue, setVenue] = useState(null);
  const [profileForm, setProfileForm] = useState({});
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef(null);

  // Discounts
  const [discounts, setDiscounts] = useState([]);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState(null);
  const [discountForm, setDiscountForm] = useState(INITIAL_DISCOUNT_FORM);
  const [discountImageFile, setDiscountImageFile] = useState(null);
  const [discountImagePreview, setDiscountImagePreview] = useState(null);
  const [savingDiscount, setSavingDiscount] = useState(false);
  const discountFileRef = useRef(null);

  // Flash Campaigns
  const [flashCampaigns, setFlashCampaigns] = useState([]);
  const [flashForm, setFlashForm] = useState({ title: '', rate: 30, hours: 3 });
  const [creatingFlash, setCreatingFlash] = useState(false);

  // Visits & Reviews
  const [visits, setVisits] = useState([]);
  const [reviews, setReviews] = useState([]);

  const showToast = (type, text) => {
    setFeedback({ type, text });
    if (type === 'success') {
      setTimeout(() => setFeedback(null), 3500);
    }
  };

  const fetchAll = async () => {
    setLoading(true);
    const [venueRes, discRes, flashRes, visitRes, revRes] = await Promise.all([
      supabase.from('venues').select('*').eq('id', id).maybeSingle(),
      supabase.from('discounts').select('*').eq('venue_id', id).order('created_at', { ascending: false }),
      supabase.from('flash_campaigns').select('*').eq('venue_id', id).order('created_at', { ascending: false }),
      supabase.from('visits').select('*').or(`venue_id.eq.${id},business_id.eq.${id}`).order('created_at', { ascending: false }).limit(30),
      supabase.from('reviews').select('*').eq('venue_id', id).order('created_at', { ascending: false })
    ]);

    if (venueRes.data) {
      const v = venueRes.data;
      setVenue(v);
      setProfileForm({
        name: v.name || '',
        category: v.category || 'Cafe',
        address: v.address || '',
        google_maps_url: v.google_maps_url || '',
        lat: v.lat ?? 37.99,
        lng: v.lng ?? 32.51,
        hours: v.hours || '',
        phone: v.phone || '',
        instagram: v.instagram || '',
        website: v.website || '',
        contact_name: v.contact_name || '',
        rating: v.rating ?? 4.5,
        description: v.description || '',
        image_url: v.image_url || ''
      });
    }

    if (discRes.data) {
      const sorted = [...discRes.data].sort((a, b) =>
        Boolean(b.is_featured) === Boolean(a.is_featured) ? 0 : b.is_featured ? 1 : -1
      );
      setDiscounts(sorted);
    }
    if (flashRes.data) setFlashCampaigns(flashRes.data);
    if (visitRes.data) setVisits(visitRes.data);
    if (revRes.data) setReviews(revRes.data);

    setLoading(false);
  };

  useEffect(() => {
    fetchAll();
  }, [id]);

  // ── LOGO UPLOAD ──
  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    setFeedback(null);
    try {
      const publicUrl = await uploadToBestBucket(
        file,
        `venues/admin-logo-${id}-${Date.now()}.jpg`,
        ['business-assets', 'venue-images', 'discount-images']
      );
      const { error } = await supabase.from('venues').update({ image_url: publicUrl }).eq('id', id);
      if (error) throw error;
      setProfileForm((p) => ({ ...p, image_url: publicUrl }));
      setVenue((v) => (v ? { ...v, image_url: publicUrl } : v));
      showToast('success', 'İşletme profil fotoğrafı başarıyla güncellendi!');
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setUploadingLogo(false);
    }
  };

  // ── SAVE PROFILE ──
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    setFeedback(null);
    try {
      const parsedCoords = parseGoogleMapsLink(profileForm.google_maps_url);
      const finalLat = parsedCoords ? parsedCoords.lat : parseFloat(profileForm.lat) || 37.99;
      const finalLng = parsedCoords ? parsedCoords.lng : parseFloat(profileForm.lng) || 32.51;

      const corePayload = {
        name: profileForm.name.trim(),
        category: profileForm.category,
        address: profileForm.address.trim(),
        google_maps_url: profileForm.google_maps_url.trim() || null,
        lat: finalLat,
        lng: finalLng,
        phone: profileForm.phone.trim(),
        instagram: profileForm.instagram.trim().replace(/^@/, ''),
        rating: parseFloat(profileForm.rating) || 4.5,
        image_url: profileForm.image_url.trim() || null
      };

      const fullPayload = {
        ...corePayload,
        hours: profileForm.hours.trim(),
        website: profileForm.website.trim(),
        contact_name: profileForm.contact_name.trim(),
        description: profileForm.description.trim()
      };

      let { error } = await supabase.from('venues').update(fullPayload).eq('id', id);
      if (
        error &&
        (error.message?.includes('contact_name') ||
          error.message?.includes('website') ||
          error.message?.includes('hours') ||
          error.message?.includes('description'))
      ) {
        const retry = await supabase.from('venues').update(corePayload).eq('id', id);
        if (retry.error) throw retry.error;
        showToast('success', 'Temel bilgiler güncellendi (ek alanlar için setup_business_profile.sql çalıştırın).');
      } else if (error) {
        throw error;
      } else {
        showToast('success', 'İşletme profili ve konum bilgileri güncellendi!');
      }

      setProfileForm((p) => ({ ...p, lat: finalLat, lng: finalLng }));
      setVenue((v) => ({ ...v, ...fullPayload }));
    } catch (err) {
      showToast('error', 'Profil güncellenemedi: ' + err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  // ── DISCOUNTS CRUD ──
  const openCreateDiscount = () => {
    setEditingDiscount(null);
    setDiscountForm({ ...INITIAL_DISCOUNT_FORM, is_featured: discounts.length === 0 });
    setDiscountImageFile(null);
    setDiscountImagePreview(null);
    setShowDiscountModal(true);
  };

  const openEditDiscount = (d) => {
    setEditingDiscount(d);
    const priceBased = isPriceDiscount(d);
    setDiscountForm({
      title: d.title || '',
      description: d.description || '',
      discount_type: priceBased ? 'price' : 'percentage',
      rate: d.rate ? String(d.rate) : '',
      original_price: d.original_price ? String(d.original_price) : '',
      discounted_price: d.discounted_price ? String(d.discounted_price) : '',
      is_active: d.is_active !== false,
      is_featured: Boolean(d.is_featured)
    });
    setDiscountImageFile(null);
    setDiscountImagePreview(d.image_url || null);
    setShowDiscountModal(true);
  };

  const handleSaveDiscount = async (e) => {
    e.preventDefault();
    setSavingDiscount(true);
    try {
      let payload = {
        venue_id: id,
        title: discountForm.title.trim(),
        description: discountForm.description.trim(),
        discount_type: discountForm.discount_type,
        is_active: discountForm.is_active,
        is_featured: discountForm.is_featured
      };

      if (discountForm.discount_type === 'price') {
        const orig = parseFloat(discountForm.original_price);
        const disc = parseFloat(discountForm.discounted_price);
        if (!Number.isFinite(orig) || !Number.isFinite(disc) || disc >= orig || disc <= 0) {
          throw new Error('Öğrenci fiyatı önceki fiyattan düşük ve geçerli olmalıdır.');
        }
        payload.original_price = orig;
        payload.discounted_price = disc;
        payload.rate = calculateSavingsPercent(orig, disc);
      } else {
        const r = parseInt(discountForm.rate, 10);
        if (!Number.isFinite(r) || r < 1 || r > 100) {
          throw new Error('İndirim oranı 1 ile 100 arasında olmalıdır.');
        }
        payload.rate = r;
        payload.original_price = null;
        payload.discounted_price = null;
      }

      let finalImg = editingDiscount?.image_url || null;
      if (discountImageFile) {
        finalImg = await uploadToBestBucket(
          discountImageFile,
          `${id}/admin-disc-${Date.now()}.jpg`,
          ['discount-images', 'business-assets', 'venue-images']
        );
      }
      if (finalImg) payload.image_url = finalImg;

      if (payload.is_featured) {
        await supabase.from('discounts').update({ is_featured: false }).eq('venue_id', id);
      }

      const res = editingDiscount
        ? await supabase.from('discounts').update(payload).eq('id', editingDiscount.id)
        : await supabase.from('discounts').insert(payload);

      if (res.error) throw res.error;

      setShowDiscountModal(false);
      showToast('success', editingDiscount ? 'İndirim güncellendi!' : 'Yeni indirim eklendi!');
      fetchAll();
    } catch (err) {
      alert('Hata: ' + err.message);
    } finally {
      setSavingDiscount(false);
    }
  };

  const toggleDiscountActive = async (d) => {
    const { error } = await supabase.from('discounts').update({ is_active: !d.is_active }).eq('id', d.id);
    if (!error) fetchAll();
  };

  const setDiscountFeatured = async (d) => {
    await supabase.from('discounts').update({ is_featured: false }).eq('venue_id', id);
    await supabase.from('discounts').update({ is_featured: true }).eq('id', d.id);
    showToast('success', `"${d.title}" vitrinde öne çıkarıldı!`);
    fetchAll();
  };

  const deleteDiscount = async (did) => {
    if (!window.confirm('Bu indirimi silmek istediğinize emin misiniz?')) return;
    await supabase.from('discounts').delete().eq('id', did);
    fetchAll();
  };

  // ── FLASH CAMPAIGNS ──
  const handleCreateFlash = async (e) => {
    e.preventDefault();
    if (!flashForm.title.trim()) return;
    setCreatingFlash(true);
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + parseInt(flashForm.hours, 10));
    const { error } = await supabase.from('flash_campaigns').insert({
      venue_id: id,
      title: flashForm.title.trim(),
      rate: parseInt(flashForm.rate, 10),
      expires_at: expiresAt.toISOString()
    });
    setCreatingFlash(false);
    if (error) {
      showToast('error', 'Flaş kampanya oluşturulamadı: ' + error.message);
    } else {
      setFlashForm({ title: '', rate: 30, hours: 3 });
      showToast('success', 'Flaş kampanya yayına alındı!');
      fetchAll();
    }
  };

  const deleteFlash = async (fid) => {
    if (!window.confirm('Flaş kampanya sonlandırılsın mı?')) return;
    await supabase.from('flash_campaigns').delete().eq('id', fid);
    fetchAll();
  };

  // ── QR DOWNLOAD & PRINT ──
  const handleDownloadQR = () => {
    const svg = document.getElementById(`admin-qr-${id}`);
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.onload = () => {
      canvas.width = img.width + 60;
      canvas.height = img.height + 60;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 30, 30);
      const a = document.createElement('a');
      a.download = `kampuspay_qr_${venue?.name || id}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
  };

  const handlePrintQR = () => {
    const svg = document.getElementById(`admin-qr-${id}`);
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const win = window.open('', '_blank', 'width=600,height=700');
    if (!win) return;
    win.document.write(`
      <html>
        <head><title>${venue?.name} - Kampüs Pay QR</title>
        <style>body{font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center;}.card{border:3px solid #0f172a;border-radius:28px;padding:40px;max-width:360px;}h1{margin:0 0 8px;font-size:24px;}p{margin:0 0 24px;color:#475569;font-size:14px;}.qr svg{width:240px;height:240px;}.foot{margin-top:20px;font-weight:800;font-size:13px;background:#FFD600;padding:8px 16px;border-radius:999px;display:inline-block;}</style>
        </head>
        <body><div class="card"><h1>${venue?.name}</h1><p>Kampüs Pay öğrenci indirimi için okutun</p><div class="qr">${svgData}</div><div class="foot">kampuspay.com</div></div><script>window.onload=()=>window.print();</script></body>
      </html>
    `);
    win.document.close();
  };

  // ── VISITS & REVIEWS MODERATION ──
  const handleUpdateVisitStatus = async (visitId, newStatus) => {
    await supabase.from('visits').update({ status: newStatus }).eq('id', visitId);
    fetchAll();
  };

  const handleDeleteReview = async (revId) => {
    if (!window.confirm('Bu öğrenci yorumunu silmek istediğinize emin misiniz?')) return;
    await supabase.from('reviews').delete().eq('id', revId);
    fetchAll();
  };

  const handleDeleteVenue = async () => {
    if (!window.confirm(`"${venue?.name}" işletmesini kalıcı olarak silmek istediğinize emin misiniz?`)) return;
    const { error } = await supabase.from('venues').delete().eq('id', id);
    if (!error) navigate('/admin/venues');
  };

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center opacity-40">
        <Loader2 className="animate-spin mb-3" size={40} />
        <p className="text-xs font-black uppercase tracking-widest">İşletme Yönetim Merkezi Yükleniyor...</p>
      </div>
    );
  }

  if (!venue) {
    return (
      <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
        <p className="text-slate-600 font-bold mb-4">İşletme bulunamadı.</p>
        <button onClick={() => navigate('/admin/venues')} className="bg-slate-900 text-white px-6 py-3 rounded-xl text-xs font-bold">
          Mekanlara Dön
        </button>
      </div>
    );
  }

  const approvedVisits = visits.filter((v) => v.status === 'onaylandi');
  const uniqueStudents = new Set(approvedVisits.map((v) => v.user_id || v.student_id)).size;
  const activeDiscountsCount = discounts.filter((d) => d.is_active !== false).length;

  return (
    <div className="space-y-6">
      {/* Top Back & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          onClick={() => navigate('/admin/venues')}
          className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-500 hover:text-slate-900 bg-white border border-slate-200 px-4 py-2.5 rounded-xl transition-colors"
        >
          <ArrowLeft size={15} /> Tüm Mekanlar
        </button>
        <Link
          to={`/mekan/${venue.id}`}
          target="_blank"
          className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-900 bg-primary px-4 py-2.5 rounded-xl hover:brightness-95 transition-all shadow-sm"
        >
          Canlı Sayfayı Gör <ExternalLink size={14} />
        </Link>
      </div>

      {/* Hero Business Header Card */}
      <div className="bg-slate-900 text-white rounded-[2rem] p-6 sm:p-8 shadow-xl relative overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              onChange={handleLogoUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingLogo}
              onClick={() => logoInputRef.current?.click()}
              className="relative w-28 h-28 rounded-3xl overflow-hidden bg-white p-1.5 border-2 border-white/30 shrink-0 group shadow-2xl flex items-center justify-center"
              title="Profil fotoğrafını değiştir"
            >
              {profileForm.image_url ? (
                <img src={profileForm.image_url} alt={venue.name} className="max-w-full max-h-full w-auto h-auto object-contain rounded-2xl" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-300">
                  <Store size={36} />
                </div>
              )}
              <div className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-black uppercase">
                {uploadingLogo ? <Loader2 size={20} className="animate-spin" /> : <><Camera size={18} className="mb-1" /> Değiştir</>}
              </div>
            </button>

            <div>
              <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                <span className="bg-primary text-slate-950 text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-lg">
                  {venue.category}
                </span>
                <span className="inline-flex items-center gap-1 text-amber-400 text-xs font-black">
                  <Star size={12} fill="currentColor" /> {venue.rating || '4.5'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">{venue.name}</h1>
              <p className="text-xs text-slate-400 font-medium mt-1 flex items-center gap-1.5">
                <MapPin size={12} /> {venue.address || 'Adres belirtilmemiş'}
              </p>
            </div>
          </div>

          {/* KPI Pills */}
          <div className="grid grid-cols-3 gap-3 shrink-0">
            <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl px-4 py-3 text-center">
              <p className="text-2xl font-black text-primary leading-none">{activeDiscountsCount}</p>
              <p className="text-[9px] font-bold text-slate-300 uppercase tracking-wider mt-1">Aktif İndirim</p>
            </div>
            <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl px-4 py-3 text-center">
              <p className="text-2xl font-black text-white leading-none">{approvedVisits.length}</p>
              <p className="text-[9px] font-bold text-slate-300 uppercase tracking-wider mt-1">Kullanım</p>
            </div>
            <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl px-4 py-3 text-center">
              <p className="text-2xl font-black text-emerald-400 leading-none">{uniqueStudents}</p>
              <p className="text-[9px] font-bold text-slate-300 uppercase tracking-wider mt-1">Tekil Öğrenci</p>
            </div>
          </div>
        </div>
        <div className="absolute -right-16 -top-16 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-2xl p-4 flex items-center gap-3 text-sm font-bold border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm">
        {[
          { key: 'profile', label: 'Profil & Logo', icon: Store },
          { key: 'discounts', label: `İndirimler (${discounts.length})`, icon: Tag },
          { key: 'qr_flash', label: 'QR & Flaş Kampanya', icon: Zap },
          { key: 'activity', label: `Ziyaret & Yorum (${visits.length})`, icon: History }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 min-w-[140px] py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
                active ? 'bg-slate-900 text-white shadow-md' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon size={15} /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* ════════════════ TAB 1: PROFILE & LOGO ════════════════ */}
      {activeTab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Logo Column */}
          <div className="space-y-6">
            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm flex flex-col items-center text-center">
              <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-4">Profil Fotoğrafı / Logo</h3>
              <div className="w-full max-w-[260px] min-h-[160px] rounded-3xl overflow-hidden bg-white p-3 border-2 border-slate-200 mb-4 flex items-center justify-center shadow-sm">
                {profileForm.image_url ? (
                  <img src={profileForm.image_url} alt={venue.name} className="w-full h-auto max-h-[260px] object-contain mx-auto block rounded-2xl" />
                ) : (
                  <Store size={48} className="text-slate-300" />
                )}
              </div>
              <button
                type="button"
                disabled={uploadingLogo}
                onClick={() => logoInputRef.current?.click()}
                className="w-full bg-slate-900 text-white py-3 rounded-xl text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {uploadingLogo ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />}
                {uploadingLogo ? 'Yükleniyor...' : 'Bilgisayardan Logo Yükle'}
              </button>

              <div className="w-full mt-4 text-left">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Veya Görsel URL / Yol
                </label>
                <input
                  type="text"
                  placeholder="/images/mandala-cafe-logo.jpg veya https://..."
                  value={profileForm.image_url}
                  onChange={(e) => setProfileForm({ ...profileForm, image_url: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="bg-rose-50/70 rounded-3xl border border-rose-200 p-6">
              <h3 className="text-xs font-black text-rose-700 uppercase tracking-widest mb-2">Tehlikeli Bölge</h3>
              <p className="text-xs text-rose-600/90 font-medium mb-4">
                İşletmeyi silerseniz tüm vitrin bağlantıları kaldırılır.
              </p>
              <button
                type="button"
                onClick={handleDeleteVenue}
                className="w-full bg-white text-rose-600 border border-rose-200 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider hover:bg-rose-600 hover:text-white transition-all flex items-center justify-center gap-2"
              >
                <Trash2 size={14} /> İşletmeyi Kalıcı Sil
              </button>
            </div>
          </div>

          {/* Info Form Column */}
          <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">İşletme Adı</label>
                <input
                  required
                  type="text"
                  value={profileForm.name}
                  onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Kategori</label>
                <select
                  value={profileForm.category}
                  onChange={(e) => setProfileForm({ ...profileForm, category: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                >
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Google Maps Linki</label>
              <input
                type="url"
                placeholder="https://maps.app.goo.gl/... veya https://www.google.com/maps/..."
                value={profileForm.google_maps_url}
                onChange={(e) => setProfileForm({ ...profileForm, google_maps_url: e.target.value })}
                className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Enlem (Lat)</label>
                <input
                  type="number"
                  step="any"
                  value={profileForm.lat}
                  onChange={(e) => setProfileForm({ ...profileForm, lat: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Boylam (Lng)</label>
                <input
                  type="number"
                  step="any"
                  value={profileForm.lng}
                  onChange={(e) => setProfileForm({ ...profileForm, lng: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Puan (1 - 5)</label>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  max="5"
                  value={profileForm.rating}
                  onChange={(e) => setProfileForm({ ...profileForm, rating: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Açık Adres</label>
              <input
                type="text"
                value={profileForm.address}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Çalışma Saatleri</label>
                <input
                  type="text"
                  placeholder="09:00 - 23:30"
                  value={profileForm.hours}
                  onChange={(e) => setProfileForm({ ...profileForm, hours: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Telefon</label>
                <input
                  type="text"
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Instagram</label>
                <input
                  type="text"
                  placeholder="mandalacafe"
                  value={profileForm.instagram}
                  onChange={(e) => setProfileForm({ ...profileForm, instagram: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Yetkili Adı</label>
                <input
                  type="text"
                  value={profileForm.contact_name}
                  onChange={(e) => setProfileForm({ ...profileForm, contact_name: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Web Sitesi</label>
                <input
                  type="text"
                  value={profileForm.website}
                  onChange={(e) => setProfileForm({ ...profileForm, website: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">İşletme Açıklaması</label>
              <textarea
                rows={3}
                value={profileForm.description}
                onChange={(e) => setProfileForm({ ...profileForm, description: e.target.value })}
                className="w-full p-4 rounded-2xl bg-slate-50 border border-slate-200 font-medium text-sm text-slate-800 outline-none focus:border-slate-900 resize-none"
              />
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="bg-slate-900 text-white px-8 py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center gap-2 hover:bg-slate-800 shadow-lg disabled:opacity-50"
              >
                {savingProfile ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                {savingProfile ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ════════════════ TAB 2: DISCOUNTS MANAGER ════════════════ */}
      {activeTab === 'discounts' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <div>
              <h2 className="text-lg font-black text-slate-900">İşletme İndirimleri</h2>
              <p className="text-xs text-slate-500 font-medium">Admin olarak yeni indirim ekleyebilir, öne çıkarabilir veya mevcutları düzenleyebilirsiniz.</p>
            </div>
            <button
              onClick={openCreateDiscount}
              className="bg-slate-900 text-white px-5 py-3 rounded-xl text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-800"
            >
              <Plus size={16} /> Yeni İndirim Ekle
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-start">
            {discounts.map((d) => {
              const priceBased = isPriceDiscount(d);
              const pct = getDiscountRate(d);
              return (
                <div
                  key={d.id}
                  className={`bg-white rounded-3xl border overflow-hidden shadow-sm flex flex-col ${
                    d.is_featured ? 'border-primary ring-2 ring-primary/30' : 'border-slate-200'
                  }`}
                >
                  <div className="relative w-full bg-white border-b border-slate-100 overflow-hidden">
                    {d.image_url ? (
                      <img src={d.image_url} alt={d.title} className="w-full h-auto max-h-[300px] object-contain mx-auto block" />
                    ) : (
                      <div className="w-full h-40 bg-slate-100 flex items-center justify-center text-slate-300">
                        <Tag size={36} />
                      </div>
                    )}
                    <button
                      onClick={() => setDiscountFeatured(d)}
                      className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-black flex items-center gap-1 shadow-sm ${
                        d.is_featured
                          ? 'bg-primary text-slate-950'
                          : 'bg-white/95 text-slate-700 border border-slate-200/80 hover:bg-slate-900 hover:text-white'
                      }`}
                    >
                      <Star size={11} fill={d.is_featured ? 'currentColor' : 'none'} />
                      {d.is_featured ? 'Vitrinde Önde' : 'Öne Çıkar'}
                    </button>
                  </div>

                  <div className="p-5 flex-1 flex flex-col">
                    <div className="mb-3 inline-flex items-baseline gap-2 flex-wrap self-start bg-slate-900 text-white px-3 py-1.5 rounded-xl">
                      {priceBased ? (
                        <>
                          <span className="text-xs text-slate-400 line-through font-bold">{formatTRY(d.original_price)}</span>
                          <ArrowRight size={11} className="text-primary" />
                          <span className="text-lg font-black text-primary leading-none">{formatTRY(d.discounted_price)}</span>
                        </>
                      ) : (
                        <span className="text-lg font-black text-primary leading-none">%{pct} İNDİRİM</span>
                      )}
                    </div>
                    <h3 className="font-black text-slate-900 text-sm mb-1">{d.title}</h3>
                    <p className="text-xs text-slate-500 font-medium line-clamp-2 mb-4">
                      {d.description || 'Açıklama girilmemiş.'}
                    </p>
                    <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between">
                      <button
                        onClick={() => toggleDiscountActive(d)}
                        className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase ${
                          d.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {d.is_active ? 'Aktif' : 'Pasif'}
                      </button>
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => openEditDiscount(d)}
                          className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-900 hover:text-white flex items-center justify-center"
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          onClick={() => deleteDiscount(d.id)}
                          className="w-8 h-8 rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-600 hover:text-white flex items-center justify-center"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            {discounts.length === 0 && (
              <div className="col-span-full bg-white rounded-3xl border border-dashed border-slate-200 py-14 text-center text-slate-400 text-sm font-medium">
                Bu işletmeye ait indirim henüz yok.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ════════════════ TAB 3: QR & FLASH CAMPAIGNS ════════════════ */}
      {activeTab === 'qr_flash' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Official Venue QR */}
          <div className="bg-white rounded-3xl border border-slate-200 p-8 shadow-sm text-center flex flex-col items-center">
            <h3 className="font-black text-slate-900 text-base mb-1">Resmi Mekan QR Kodu</h3>
            <p className="text-xs text-slate-500 font-medium mb-6">Kasaya koyulacak QR kod (`unipay_biz_{id}`)</p>
            <div className="p-4 rounded-3xl border-2 border-slate-100 bg-white mb-6">
              <QRCodeSVG
                id={`admin-qr-${id}`}
                value={`unipay_biz_${id}`}
                size={180}
                level="H"
              />
            </div>
            <div className="flex gap-2 w-full">
              <button
                onClick={handleDownloadQR}
                className="flex-1 bg-slate-900 text-white py-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 hover:bg-slate-800"
              >
                <Download size={14} /> İndir
              </button>
              <button
                onClick={handlePrintQR}
                className="flex-1 bg-slate-100 text-slate-700 py-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 hover:bg-slate-200"
              >
                <Printer size={14} /> Yazdır
              </button>
            </div>
          </div>

          {/* Flash Campaign Create & List */}
          <div className="lg:col-span-2 space-y-6">
            <form onSubmit={handleCreateFlash} className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                <Zap size={18} className="text-rose-500" /> Bu Mekan İçin Flaş Kampanya Başlat
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  required
                  type="text"
                  placeholder="Başlık (Örn: Akşam Kahve Fırsatı!)"
                  value={flashForm.title}
                  onChange={(e) => setFlashForm({ ...flashForm, title: e.target.value })}
                  className="sm:col-span-2 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:border-slate-900"
                />
                <input
                  required
                  type="number"
                  min="1"
                  max="100"
                  placeholder="Oran (%)"
                  value={flashForm.rate}
                  onChange={(e) => setFlashForm({ ...flashForm, rate: e.target.value })}
                  className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:border-slate-900"
                />
                <input
                  required
                  type="number"
                  min="1"
                  max="72"
                  placeholder="Süre (Saat)"
                  value={flashForm.hours}
                  onChange={(e) => setFlashForm({ ...flashForm, hours: e.target.value })}
                  className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:border-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={creatingFlash}
                className="bg-rose-600 text-white px-6 py-3 rounded-xl text-xs font-black uppercase tracking-widest hover:bg-rose-700 disabled:opacity-50"
              >
                {creatingFlash ? 'Başlatılıyor...' : 'Flaş Kampanyayı Başlat'}
              </button>
            </form>

            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm">
              <h3 className="font-bold text-slate-900 text-sm mb-4">Kampanya Geçmişi ({flashCampaigns.length})</h3>
              <div className="divide-y divide-slate-100">
                {flashCampaigns.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">Bu mekana ait flaş kampanya yok.</p>
                ) : (
                  flashCampaigns.map((fc) => {
                    const isExpired = new Date(fc.expires_at) < new Date();
                    return (
                      <div key={fc.id} className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-slate-900">{fc.title}</span>
                            <span className="bg-rose-50 text-rose-600 text-xs font-black px-2 py-0.5 rounded-md">%{fc.rate}</span>
                            {isExpired && (
                              <span className="bg-slate-100 text-slate-400 text-[10px] font-bold px-2 py-0.5 rounded-full">Süresi Doldu</span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 font-medium mt-0.5 flex items-center gap-1">
                            <Clock size={11} /> Bitiş: {new Date(fc.expires_at).toLocaleString('tr-TR')}
                          </p>
                        </div>
                        <button onClick={() => deleteFlash(fc.id)} className="text-slate-400 hover:text-rose-600 p-2">
                          <Trash2 size={15} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ TAB 4: VISITS & REVIEWS ════════════════ */}
      {activeTab === 'activity' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Visits */}
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Users size={15} /> Son QR Ziyaretleri ({visits.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
              {visits.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-400 font-medium">Henüz QR kullanımı yok.</p>
              ) : (
                visits.map((v) => (
                  <div key={v.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-black text-slate-900">
                        Kod #{v.pin_code} {v.discount_title ? `· ${v.discount_title}` : ''} {v.discount_label ? `(${v.discount_label})` : ''}
                      </p>
                      <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                        {new Date(v.created_at).toLocaleString('tr-TR')}
                      </p>
                    </div>
                    {v.status === 'bekliyor' ? (
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => handleUpdateVisitStatus(v.id, 'onaylandi')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-black"
                        >
                          Onayla
                        </button>
                        <button
                          onClick={() => handleUpdateVisitStatus(v.id, 'reddedildi')}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 text-[10px] font-black"
                        >
                          Reddet
                        </button>
                      </div>
                    ) : (
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                          v.status === 'onaylandi' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {v.status}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Reviews */}
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <MessageSquare size={15} /> Öğrenci Yorumları ({reviews.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
              {reviews.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-400 font-medium">Henüz yorum yapılmamış.</p>
              ) : (
                reviews.map((r) => (
                  <div key={r.id} className="p-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-amber-500 text-xs font-black">★ {r.rating}/5</span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {new Date(r.created_at).toLocaleDateString('tr-TR')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 font-medium leading-relaxed">{r.comment || 'Yorum metni yok.'}</p>
                    </div>
                    <button onClick={() => handleDeleteReview(r.id)} className="p-1.5 text-slate-400 hover:text-rose-600 shrink-0">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ DISCOUNT CREATE / EDIT MODAL ════════════════ */}
      {showDiscountModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-black text-slate-900 text-base">
                {editingDiscount ? 'İndirimi Düzenle' : `${venue.name} · Yeni İndirim`}
              </h3>
              <button onClick={() => setShowDiscountModal(false)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveDiscount} className="p-6 overflow-y-auto space-y-4">
              {/* Image Picker */}
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">İndirim Görseli</label>
                <input
                  ref={discountFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setDiscountImageFile(f);
                      setDiscountImagePreview(URL.createObjectURL(f));
                    }
                  }}
                />
                {discountImagePreview ? (
                  <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-white p-2">
                    <img src={discountImagePreview} alt="" className="w-full h-auto max-h-[240px] object-contain mx-auto block rounded-xl" />
                    <button
                      type="button"
                      onClick={() => discountFileRef.current?.click()}
                      className="absolute bottom-3 right-3 bg-slate-900/85 text-white text-[10px] font-black px-3 py-1.5 rounded-lg shadow-md"
                    >
                      Değiştir
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => discountFileRef.current?.click()}
                    className="w-full h-28 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center gap-1 text-slate-500 hover:border-primary"
                  >
                    <ImagePlus size={20} />
                    <span className="text-xs font-bold">Görsel Seç</span>
                  </button>
                )}
              </div>

              {/* Type Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setDiscountForm({ ...discountForm, discount_type: 'percentage' })}
                  className={`py-2 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                    discountForm.discount_type === 'percentage' ? 'bg-slate-900 text-white' : 'text-slate-500'
                  }`}
                >
                  <Percent size={13} /> Yüzde (%)
                </button>
                <button
                  type="button"
                  onClick={() => setDiscountForm({ ...discountForm, discount_type: 'price' })}
                  className={`py-2 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                    discountForm.discount_type === 'price' ? 'bg-slate-900 text-white' : 'text-slate-500'
                  }`}
                >
                  <Banknote size={13} /> Eski / Yeni Fiyat (₺)
                </button>
              </div>

              <input
                required
                type="text"
                placeholder="İndirim Başlığı (Örn: Tüm Kahvelerde %20)"
                value={discountForm.title}
                onChange={(e) => setDiscountForm({ ...discountForm, title: e.target.value })}
                className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:border-slate-900"
              />

              <textarea
                rows={2}
                placeholder="İndirim açıklaması ve geçerlilik koşulları..."
                value={discountForm.description}
                onChange={(e) => setDiscountForm({ ...discountForm, description: e.target.value })}
                className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium outline-none focus:border-slate-900 resize-none"
              />

              {discountForm.discount_type === 'percentage' ? (
                <input
                  required
                  type="number"
                  min="1"
                  max="100"
                  placeholder="İndirim Oranı (%)"
                  value={discountForm.rate}
                  onChange={(e) => setDiscountForm({ ...discountForm, rate: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:border-slate-900"
                />
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="1"
                    placeholder="Önceki Fiyat (₺)"
                    value={discountForm.original_price}
                    onChange={(e) => setDiscountForm({ ...discountForm, original_price: e.target.value })}
                    className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:border-slate-900"
                  />
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="1"
                    placeholder="Öğrenci Fiyatı (₺)"
                    value={discountForm.discounted_price}
                    onChange={(e) => setDiscountForm({ ...discountForm, discounted_price: e.target.value })}
                    className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-emerald-700 outline-none focus:border-slate-900"
                  />
                </div>
              )}

              <div className="flex items-center justify-between text-xs font-bold text-slate-700 bg-slate-50 p-3 rounded-xl">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={discountForm.is_active}
                    onChange={(e) => setDiscountForm({ ...discountForm, is_active: e.target.checked })}
                  />
                  Aktif
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={discountForm.is_featured}
                    onChange={(e) => setDiscountForm({ ...discountForm, is_featured: e.target.checked })}
                  />
                  Vitrinde Öne Çıkar (★)
                </label>
              </div>

              <button
                type="submit"
                disabled={savingDiscount}
                className="w-full bg-slate-900 text-white py-3.5 rounded-xl font-black text-xs uppercase tracking-widest hover:bg-slate-800 disabled:opacity-50"
              >
                {savingDiscount ? 'Kaydediliyor...' : editingDiscount ? 'Güncelle' : 'İndirimi Kaydet'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminVenueManager;
