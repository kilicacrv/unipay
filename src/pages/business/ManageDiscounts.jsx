import React, { useState, useEffect, useRef } from 'react';
import {
  Tag,
  Plus,
  X,
  Loader2,
  CheckCircle,
  Trash2,
  AlertCircle,
  Coffee,
  Users,
  Star,
  Cake,
  Sparkles,
  Percent,
  Banknote,
  ArrowRight,
  ImagePlus,
  Edit3,
  FileText
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { findBusinessVenue } from '../../lib/businessVenue';
import {
  calculateSavingsPercent,
  formatTRY,
  isPriceDiscount,
  getDiscountRate
} from '../../lib/discountFormat';

const MAX_ACTIVE_DISCOUNTS = 5;

const DISCOUNT_TEMPLATES = [
  {
    id: 'classic',
    icon: Star,
    label: 'Öğrenci Klasiği',
    title: 'Tüm Menüde Geçerli Öğrenci İndirimi',
    description: 'Haftanın her günü tüm ürünlerde geçerlidir. Başka kampanyalarla birleştirilemez.',
    discount_type: 'percentage',
    rate: 15,
    color: 'bg-emerald-100 text-emerald-600'
  },
  {
    id: 'coffee-price',
    icon: Coffee,
    label: 'Öğrenci Kahvesi',
    title: 'Seçili Kahvelerde Öğrenci Fiyatı',
    description: 'Orta boy Americano, Latte ve Ice Latte çeşitlerinde gün boyu geçerlidir.',
    discount_type: 'price',
    original_price: 140,
    discounted_price: 95,
    color: 'bg-amber-100 text-amber-600'
  },
  {
    id: 'menu-price',
    icon: Cake,
    label: 'Menü Fırsatı',
    title: 'Öğrenci Menüsü Özel Fiyat',
    description: 'Ana ürün, yan ürün ve 1 adet içecek dahildir. Masa servisinde ve gel-al siparişlerde geçerlidir.',
    discount_type: 'price',
    original_price: 260,
    discounted_price: 185,
    color: 'bg-rose-100 text-rose-600'
  },
  {
    id: 'happy-hour',
    icon: Users,
    label: 'Mutlu Saatler',
    title: 'Hafta İçi 09:00 - 14:00 Özel İndirim',
    description: 'Sadece hafta içi 09:00 - 14:00 saatleri arasında yapılan alışverişlerde geçerlidir.',
    discount_type: 'percentage',
    rate: 20,
    color: 'bg-blue-100 text-blue-600'
  }
];

const INITIAL_FORM = {
  title: '',
  description: '',
  discount_type: 'percentage',
  rate: '',
  original_price: '',
  discounted_price: '',
  is_active: true,
  is_featured: false
};

// Yüklemeden önce görseli optimize et (maks. 1200px JPEG)
const compressDiscountImage = (file) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1200;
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
        0.82
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Görsel okunamadı.'));
    };
    img.src = url;
  });

const ManageDiscounts = () => {
  const [showForm, setShowForm] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState(null);
  const [loading, setLoading] = useState(false);
  const [discounts, setDiscounts] = useState([]);
  const [venueId, setVenueId] = useState(null);
  const [fetching, setFetching] = useState(true);
  const [success, setSuccess] = useState(false);
  const [formError, setFormError] = useState('');
  const [formData, setFormData] = useState(INITIAL_FORM);

  // Image state
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    fetchBusinessVenue();
  }, []);

  const fetchBusinessVenue = async () => {
    setFetching(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setFetching(false);
      return;
    }

    const venue = await findBusinessVenue(user);
    if (venue) {
      setVenueId(venue.id);
      fetchDiscounts(venue.id);
    } else {
      setFetching(false);
    }
  };

  const fetchDiscounts = async (vid) => {
    setFetching(true);
    const { data, error } = await supabase
      .from('discounts')
      .select('*')
      .eq('venue_id', vid)
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      // is_featured sütunu henüz yoksa fallback sıralama
      const { data: fallbackData } = await supabase
        .from('discounts')
        .select('*')
        .eq('venue_id', vid)
        .order('created_at', { ascending: false });
      if (fallbackData) setDiscounts(fallbackData);
    } else if (data) {
      setDiscounts(data);
    }
    setFetching(false);
  };

  const activeCount = discounts.filter((d) => d.is_active !== false).length;

  const openCreateForm = () => {
    setEditingDiscount(null);
    setFormError('');
    setFormData({
      ...INITIAL_FORM,
      is_active: activeCount < MAX_ACTIVE_DISCOUNTS,
      is_featured: discounts.length === 0
    });
    setImageFile(null);
    setImagePreview(null);
    setShowForm(true);
  };

  const openEditForm = (discount) => {
    setEditingDiscount(discount);
    setFormError('');
    const priceBased = isPriceDiscount(discount);
    setFormData({
      title: discount.title || '',
      description: discount.description || '',
      discount_type: priceBased ? 'price' : 'percentage',
      rate: discount.rate ? String(discount.rate) : '',
      original_price: discount.original_price ? String(discount.original_price) : '',
      discounted_price: discount.discounted_price ? String(discount.discounted_price) : '',
      is_active: discount.is_active !== false,
      is_featured: Boolean(discount.is_featured)
    });
    setImageFile(null);
    setImagePreview(discount.image_url || null);
    setShowForm(true);
  };

  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormError('Lütfen geçerli bir görsel dosyası seçin (JPG, PNG, WEBP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFormError('Görsel boyutu en fazla 10MB olmalıdır.');
      return;
    }
    setFormError('');
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const uploadDiscountImage = async (file, vid) => {
    const compressed = await compressDiscountImage(file);
    const filePath = `${vid}/${Date.now()}.jpg`;

    // Önce discount-images bucket'ına yükle, yoksa business-assets'e fallback yap
    const firstTry = await supabase.storage
      .from('discount-images')
      .upload(filePath, compressed, { contentType: 'image/jpeg' });

    if (!firstTry.error) {
      const { data: { publicUrl } } = supabase.storage
        .from('discount-images')
        .getPublicUrl(filePath);
      return publicUrl;
    }

    const fallbackPath = `discounts/${filePath}`;
    const secondTry = await supabase.storage
      .from('business-assets')
      .upload(fallbackPath, compressed, { contentType: 'image/jpeg' });

    if (secondTry.error) {
      throw new Error('Görsel yüklenemedi: ' + (firstTry.error?.message || secondTry.error?.message));
    }

    const { data: { publicUrl } } = supabase.storage
      .from('business-assets')
      .getPublicUrl(fallbackPath);
    return publicUrl;
  };

  const applyTemplate = (t) => {
    setFormError('');
    if (t.discount_type === 'price') {
      setFormData({
        ...formData,
        title: t.title,
        description: t.description,
        discount_type: 'price',
        rate: '',
        original_price: String(t.original_price),
        discounted_price: String(t.discounted_price)
      });
    } else {
      setFormData({
        ...formData,
        title: t.title,
        description: t.description,
        discount_type: 'percentage',
        rate: String(t.rate),
        original_price: '',
        discounted_price: ''
      });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!venueId) {
      setFormError('Mekanınız henüz sisteme eklenmemiş. Lütfen admin ile iletişime geçin.');
      return;
    }

    // Zorunlu görsel kontrolü
    if (!imageFile && !imagePreview) {
      setFormError('Lütfen indiriminizi temsil eden bir ürün veya mekan görseli ekleyin (zorunlu).');
      return;
    }

    // Zorunlu açıklama kontrolü
    const cleanDesc = formData.description.trim();
    if (cleanDesc.length < 10) {
      setFormError('Kafa karışıklığını önlemek için lütfen en az 10 karakterlik net bir indirim açıklaması yazın.');
      return;
    }

    // Maksimum aktif indirim sınırı kontrolü
    const wasAlreadyActive = editingDiscount && editingDiscount.is_active !== false;
    if (formData.is_active && !wasAlreadyActive && activeCount >= MAX_ACTIVE_DISCOUNTS) {
      setFormError(`Aynı anda en fazla ${MAX_ACTIVE_DISCOUNTS} aktif indirim yayınlayabilirsiniz. Yeni birini aktif etmek için önce mevcutlardan birini pasife alın.`);
      return;
    }

    let payload = {
      title: formData.title.trim(),
      description: cleanDesc,
      is_active: formData.is_active,
      is_featured: formData.is_featured,
      venue_id: venueId,
      discount_type: formData.discount_type
    };

    if (formData.discount_type === 'price') {
      const orig = parseFloat(formData.original_price);
      const disc = parseFloat(formData.discounted_price);

      if (!Number.isFinite(orig) || orig <= 0 || !Number.isFinite(disc) || disc <= 0) {
        setFormError('Lütfen geçerli bir önceki fiyat ve indirimli fiyat girin.');
        return;
      }
      if (disc >= orig) {
        setFormError('Öğrenciye özel yeni fiyat, önceki fiyattan düşük olmalıdır.');
        return;
      }

      payload = {
        ...payload,
        original_price: orig,
        discounted_price: disc,
        rate: calculateSavingsPercent(orig, disc)
      };
    } else {
      const parsedRate = parseInt(formData.rate, 10);
      if (!Number.isFinite(parsedRate) || parsedRate < 1 || parsedRate > 100) {
        setFormError('İndirim oranı 1 ile 100 arasında olmalıdır.');
        return;
      }
      payload = {
        ...payload,
        rate: parsedRate,
        original_price: null,
        discounted_price: null
      };
    }

    setLoading(true);
    try {
      let finalImageUrl = editingDiscount?.image_url || null;
      if (imageFile) {
        finalImageUrl = await uploadDiscountImage(imageFile, venueId);
      }
      payload.image_url = finalImageUrl;

      // Eğer vitrinde öne çıkar seçildiyse diğer indirimlerin is_featured'ını kapat
      if (payload.is_featured) {
        await supabase
          .from('discounts')
          .update({ is_featured: false })
          .eq('venue_id', venueId);
      }

      let dbError = null;
      if (editingDiscount) {
        const res = await supabase
          .from('discounts')
          .update(payload)
          .eq('id', editingDiscount.id);
        dbError = res.error;
      } else {
        const res = await supabase.from('discounts').insert(payload);
        dbError = res.error;
      }

      if (dbError) {
        if (
          dbError.message?.includes('description') ||
          dbError.message?.includes('image_url') ||
          dbError.message?.includes('is_featured')
        ) {
          throw new Error('Veritabanı sütunları eksik. Lütfen Supabase üzerinde setup_multi_discounts.sql dosyasını çalıştırın.');
        }
        throw dbError;
      }

      setSuccess(true);
      setTimeout(() => {
        setSuccess(false);
        setShowForm(false);
        setEditingDiscount(null);
        setFormData(INITIAL_FORM);
        setImageFile(null);
        setImagePreview(null);
        fetchDiscounts(venueId);
      }, 1300);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleActive = async (discount) => {
    const nextActive = !discount.is_active;
    if (nextActive && activeCount >= MAX_ACTIVE_DISCOUNTS) {
      alert(`Aynı anda en fazla ${MAX_ACTIVE_DISCOUNTS} aktif indirim yayınlayabilirsiniz.`);
      return;
    }
    const { error } = await supabase
      .from('discounts')
      .update({ is_active: nextActive })
      .eq('id', discount.id);
    if (error) {
      alert('Durum güncellenemedi: ' + error.message);
      return;
    }
    fetchDiscounts(venueId);
  };

  const handleSetFeatured = async (discount) => {
    if (!venueId) return;
    await supabase
      .from('discounts')
      .update({ is_featured: false })
      .eq('venue_id', venueId);
    const { error } = await supabase
      .from('discounts')
      .update({ is_featured: true })
      .eq('id', discount.id);
    if (error) {
      alert('Öne çıkarılamadı: ' + error.message);
      return;
    }
    fetchDiscounts(venueId);
  };

  const deleteDiscount = async (id) => {
    if (!window.confirm('Bu indirimi silmek istediğinize emin misiniz?')) return;
    const { error } = await supabase.from('discounts').delete().eq('id', id);
    if (error) {
      alert('İndirim silinemedi: ' + error.message);
      return;
    }
    fetchDiscounts(venueId);
  };

  const previewSavingsPct = calculateSavingsPercent(formData.original_price, formData.discounted_price);
  const previewSavingsTL =
    Number(formData.original_price) > Number(formData.discounted_price) && Number(formData.discounted_price) > 0
      ? Number(formData.original_price) - Number(formData.discounted_price)
      : 0;

  return (
    <div className="max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-8">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-bold text-slate-900">İndirimlerim</h1>
            {venueId && (
              <span className="text-[11px] font-black px-3 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                {activeCount} / {MAX_ACTIVE_DISCOUNTS} Aktif
              </span>
            )}
          </div>
          <p className="text-slate-500 font-medium text-sm">
            Birden fazla yüzde (%) veya net fiyat (₺) kampanyası oluşturun; görsel ve açıklama ile öğrencilerin aklında soru işareti bırakmayın.
          </p>
        </div>
        <button
          onClick={openCreateForm}
          className="bg-slate-900 text-white px-6 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors shadow-sm shrink-0"
        >
          <Plus size={18} /> Yeni İndirim Ekle
        </button>
      </div>

      {/* No Venue Warning */}
      {!fetching && !venueId && (
        <div className="bg-amber-50 border border-amber-200 rounded-3xl p-8 flex items-start gap-4">
          <AlertCircle className="text-amber-500 mt-0.5 shrink-0" size={24} />
          <div>
            <h3 className="font-bold text-amber-900 mb-1">Mekanınız Henüz Sistemde Yok</h3>
            <p className="text-amber-700 text-sm font-medium leading-relaxed">
              İndirim ekleyebilmek için mekanınızın admin tarafından platforma eklenmesi gerekiyor.
              Lütfen admin ile iletişime geçin.
            </p>
          </div>
        </div>
      )}

      {/* Discounts Grid */}
      {fetching ? (
        <div className="py-20 flex flex-col items-center opacity-20">
          <Loader2 className="animate-spin mb-4" size={40} />
          <p className="text-xs font-black uppercase tracking-widest">Yükleniyor...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-start">
          {discounts.map((discount) => {
            const priceBased = isPriceDiscount(discount);
            const pct = getDiscountRate(discount);

            return (
              <div
                key={discount.id}
                className={`bg-white rounded-[2.25rem] border overflow-hidden shadow-sm group hover:shadow-xl transition-all flex flex-col ${
                  discount.is_featured ? 'border-primary ring-2 ring-primary/25' : 'border-slate-200'
                }`}
              >
                {/* Deal Image Header — Natural Ratio & Prominent */}
                <div className="relative w-full bg-white border-b border-slate-100 overflow-hidden">
                  {discount.image_url ? (
                    <img
                      src={discount.image_url}
                      alt={discount.title}
                      className="w-full h-auto max-h-[340px] object-contain mx-auto block group-hover:scale-[1.02] transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-44 bg-gradient-to-br from-slate-100 to-slate-200 flex items-center justify-center text-slate-300">
                      <Tag size={44} />
                    </div>
                  )}

                  {/* Top Badges */}
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleSetFeatured(discount)}
                      title="Ana vitrinde öne çıkar"
                      className={`px-3 py-1 rounded-full text-[10px] font-black flex items-center gap-1 backdrop-blur-md transition-all shadow-sm ${
                        discount.is_featured
                          ? 'bg-primary text-slate-950'
                          : 'bg-white/95 text-slate-700 border border-slate-200/80 hover:bg-slate-900 hover:text-white'
                      }`}
                    >
                      <Star size={11} fill={discount.is_featured ? 'currentColor' : 'none'} />
                      {discount.is_featured ? 'Vitrin Fırsatı' : 'Öne Çıkar'}
                    </button>

                    {priceBased && pct > 0 && (
                      <span className="bg-emerald-500 text-white text-[10px] font-black px-2.5 py-1 rounded-full shadow-md">
                        %{pct} TASARRUF
                      </span>
                    )}
                  </div>
                </div>

                {/* Price, Title & Description */}
                <div className="p-5 flex-1 flex flex-col">
                  {/* Prominent Price / Rate Strip */}
                  <div className="mb-3 inline-flex items-baseline gap-2 flex-wrap self-start bg-slate-900 text-white px-3.5 py-2 rounded-2xl shadow-sm">
                    {priceBased ? (
                      <>
                        <span className="text-xs font-bold text-slate-400 line-through decoration-rose-400 decoration-2">
                          {formatTRY(discount.original_price)}
                        </span>
                        <ArrowRight size={12} className="text-primary shrink-0" />
                        <span className="text-xl font-black text-primary tracking-tight leading-none">
                          {formatTRY(discount.discounted_price)}
                        </span>
                      </>
                    ) : (
                      <span className="text-xl font-black text-primary tracking-tight leading-none">
                        %{pct} İNDİRİM
                      </span>
                    )}
                  </div>

                  <h3 className="font-black text-slate-900 text-base leading-snug mb-1.5">
                    {discount.title}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium leading-relaxed line-clamp-3 mb-4">
                    {discount.description || 'Açıklama eklenmemiş — düzenleyerek geçerlilik koşullarını ekleyebilirsiniz.'}
                  </p>

                  {/* Footer Controls */}
                  <div className="mt-auto pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <button
                        onClick={() => toggleActive(discount)}
                        className={`w-11 h-6 rounded-full relative transition-colors ${discount.is_active ? 'bg-emerald-500' : 'bg-slate-200'}`}
                      >
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm transition-all ${discount.is_active ? 'left-6' : 'left-1'}`} />
                      </button>
                      <span className={`text-[11px] font-black uppercase tracking-wider ${discount.is_active ? 'text-emerald-600' : 'text-slate-400'}`}>
                        {discount.is_active ? 'Aktif' : 'Pasif'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => openEditForm(discount)}
                        className="w-9 h-9 bg-slate-100 text-slate-600 rounded-xl flex items-center justify-center hover:bg-slate-900 hover:text-white transition-all"
                        title="Düzenle"
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        onClick={() => deleteDiscount(discount.id)}
                        className="w-9 h-9 bg-rose-50 text-rose-400 rounded-xl flex items-center justify-center hover:bg-rose-500 hover:text-white transition-all"
                        title="Sil"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Empty State */}
          {!fetching && discounts.length === 0 && venueId && (
            <div className="col-span-full py-12 text-center">
              <div className="text-center py-20 bg-white rounded-3xl border border-slate-200 border-dashed">
                <Tag size={48} className="mx-auto text-slate-300 mb-4" />
                <h3 className="text-lg font-bold text-slate-900 mb-2">Henüz İndirim Yok</h3>
                <p className="text-slate-400 font-medium text-sm mb-6">İlk indiriminizi görseli ve açıklamasıyla oluşturun, öğrencilere net fırsatlar sunun.</p>
                <button
                  onClick={openCreateForm}
                  className="bg-slate-900 text-white px-6 py-3 rounded-xl font-bold inline-flex items-center gap-2 hover:bg-slate-800 transition-all"
                >
                  <Plus size={20} /> İlk İndirimi Ekle
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Slide-over / Bottom Sheet Form */}
      {showForm && (
        <div className="fixed inset-0 z-[60] overflow-hidden flex flex-col justify-end md:justify-start">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm transition-opacity" onClick={() => setShowForm(false)} />

          <div className="relative w-full max-w-lg mx-auto md:mx-0 md:absolute md:right-0 md:inset-y-0 bg-white shadow-2xl flex flex-col rounded-t-[2rem] md:rounded-none md:rounded-l-[2rem] max-h-[92vh] md:max-h-none overflow-hidden animate-in slide-in-from-bottom-full md:slide-in-from-right-full duration-300">

            <div className="p-6 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white/90 backdrop-blur-md z-10">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Tag size={20} className="text-primary" />
                {editingDiscount ? 'İndirimi Düzenle' : 'Yeni İndirim Oluştur'}
              </h2>
              <button onClick={() => setShowForm(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar p-6 md:p-8">
              {success ? (
                <div className="text-center py-12">
                  <div className="w-16 h-16 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4">
                    <CheckCircle size={32} />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 mb-2">
                    {editingDiscount ? 'Güncellendi!' : 'Başarılı!'}
                  </h3>
                  <p className="text-slate-500 font-medium">
                    {editingDiscount ? 'İndirim değişiklikleriniz kaydedildi.' : 'İndiriminiz görseli ve açıklamasıyla yayına alındı.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-6">

                  {/* Templates Section (only on create) */}
                  {!editingDiscount && (
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <Sparkles size={16} className="text-amber-500" />
                        <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Hazır Şablonlar</h3>
                      </div>

                      <div className="flex overflow-x-auto gap-3 pb-2 -mx-6 px-6 md:mx-0 md:px-0 snap-x no-scrollbar">
                        {DISCOUNT_TEMPLATES.map(t => {
                          const Icon = t.icon;
                          const isSelected = formData.title === t.title;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => applyTemplate(t)}
                              className={`flex-none w-[148px] snap-start p-4 rounded-2xl border-2 transition-all text-left ${isSelected ? 'border-slate-900 bg-slate-900 shadow-lg' : 'border-slate-100 bg-white hover:border-slate-200'}`}
                            >
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center mb-2.5 ${isSelected ? 'bg-white/20 text-white' : t.color}`}>
                                <Icon size={18} />
                              </div>
                              <h4 className={`text-xs font-bold leading-tight mb-1 ${isSelected ? 'text-white' : 'text-slate-900'}`}>{t.label}</h4>
                              <p className={`text-[10px] font-bold ${isSelected ? 'text-primary' : 'text-slate-500'}`}>
                                {t.discount_type === 'price'
                                  ? `${t.original_price}₺ → ${t.discounted_price}₺`
                                  : `%${t.rate} Önerilen`}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {formError && (
                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-rose-700 text-xs font-bold">
                      <AlertCircle size={16} className="shrink-0 mt-0.5" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-5">
                    {/* ZORUNLU GÖRSEL YÜKLEME */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest">
                          İndirim / Ürün Görseli <span className="text-rose-500">* Zorunlu</span>
                        </label>
                        {imagePreview && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="text-[10px] font-black text-amber-600 hover:underline uppercase tracking-wider"
                          >
                            Görseli Değiştir
                          </button>
                        )}
                      </div>

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleImageSelect}
                        className="hidden"
                      />

                      {imagePreview ? (
                        <div className="relative rounded-2xl overflow-hidden border-2 border-slate-200 bg-white p-2 group">
                          <img
                            src={imagePreview}
                            alt="İndirim önizleme"
                            className="w-full h-auto max-h-[280px] object-contain mx-auto block rounded-xl"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setImageFile(null);
                              setImagePreview(null);
                              if (fileInputRef.current) fileInputRef.current.value = '';
                            }}
                            className="absolute top-3 right-3 w-8 h-8 bg-slate-900/80 text-white rounded-full flex items-center justify-center hover:bg-rose-600 transition-colors shadow-md"
                            title="Görseli kaldır"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="w-full h-40 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-amber-50/40 hover:border-primary flex flex-col items-center justify-center gap-2 transition-all group"
                        >
                          <div className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-slate-400 group-hover:text-amber-500 transition-colors">
                            <ImagePlus size={22} />
                          </div>
                          <div className="text-center px-4">
                            <p className="text-xs font-black text-slate-700">Ürünün veya Fırsatın Fotoğrafını Yükle</p>
                            <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                              Gerçek ürün fotoğrafı öğrencilerin ilgisini 3 kat artırır
                            </p>
                          </div>
                        </button>
                      )}
                    </div>

                    {/* İndirim Türü Seçici */}
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">İndirim Türü</label>
                      <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100 rounded-2xl">
                        <button
                          type="button"
                          onClick={() => {
                            setFormError('');
                            setFormData({ ...formData, discount_type: 'percentage' });
                          }}
                          className={`py-3 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all ${
                            formData.discount_type === 'percentage'
                              ? 'bg-slate-900 text-white shadow-md'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          <Percent size={15} /> Yüzde (%)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormError('');
                            setFormData({ ...formData, discount_type: 'price' });
                          }}
                          className={`py-3 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all ${
                            formData.discount_type === 'price'
                              ? 'bg-slate-900 text-white shadow-md'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          <Banknote size={15} /> Eski / Yeni Fiyat (₺)
                        </button>
                      </div>
                    </div>

                    {/* Başlık */}
                    <div>
                      <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">
                        İndirim Başlığı / Ürün Adı <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        className="w-full px-5 py-4 rounded-2xl bg-slate-50 border border-slate-200/80 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 font-bold text-slate-900 outline-none transition-all"
                        placeholder={
                          formData.discount_type === 'price'
                            ? 'Örn: Ice Latte veya Tavuk Burger Menü'
                            : 'Örn: Tüm Kahvelerde Geçerli İndirim'
                        }
                        value={formData.title}
                        onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      />
                    </div>

                    {/* ZORUNLU AÇIKLAMA / KOŞULLAR */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1">
                          <FileText size={11} /> İndirim Açıklaması &amp; Koşullar <span className="text-rose-500">* Zorunlu</span>
                        </label>
                        <span className="text-[10px] font-bold text-slate-400">
                          {formData.description.length}/220
                        </span>
                      </div>
                      <textarea
                        rows={3}
                        required
                        minLength={10}
                        maxLength={220}
                        className="w-full px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 font-medium text-sm text-slate-900 outline-none transition-all resize-none leading-relaxed"
                        placeholder="Örn: Sadece orta boy soğuk kahvelerde, hafta içi 09:00-18:00 arası geçerlidir. Diğer kampanyalarla birleştirilemez."
                        value={formData.description}
                        onChange={(e) => setFormData({ ...formData, description: e.target.value.slice(0, 220) })}
                      />
                      <p className="text-[10px] text-slate-400 font-medium mt-1 ml-1">
                        Hangi ürünlerde, hangi gün/saatlerde geçerli olduğunu net yazın ki kasada kafa karışıklığı olmasın.
                      </p>
                    </div>

                    {/* Oran veya Fiyat Alanları */}
                    {formData.discount_type === 'percentage' ? (
                      <div>
                        <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">İndirim Oranı (%)</label>
                        <div className="relative">
                          <span className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">%</span>
                          <input
                            type="number"
                            required
                            min="1"
                            max="100"
                            className="w-full pl-10 pr-5 py-4 rounded-2xl bg-slate-50 border border-slate-200/80 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 font-bold text-slate-900 outline-none transition-all"
                            placeholder="Örn: 20"
                            value={formData.rate}
                            onChange={(e) => setFormData({ ...formData, rate: e.target.value })}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Önceki Fiyat (₺)</label>
                            <div className="relative">
                              <input
                                type="number"
                                step="0.01"
                                min="1"
                                required
                                className="w-full pl-4 pr-9 py-4 rounded-2xl bg-slate-50 border border-slate-200/80 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 font-bold text-slate-900 outline-none transition-all"
                                placeholder="Örn: 150"
                                value={formData.original_price}
                                onChange={(e) => setFormData({ ...formData, original_price: e.target.value })}
                              />
                              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">₺</span>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Öğrenci Fiyatı (₺)</label>
                            <div className="relative">
                              <input
                                type="number"
                                step="0.01"
                                min="1"
                                required
                                className="w-full pl-4 pr-9 py-4 rounded-2xl bg-slate-50 border border-slate-200/80 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 font-bold text-emerald-700 outline-none transition-all"
                                placeholder="Örn: 99"
                                value={formData.discounted_price}
                                onChange={(e) => setFormData({ ...formData, discounted_price: e.target.value })}
                              />
                              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-emerald-600 font-bold text-sm">₺</span>
                            </div>
                          </div>
                        </div>

                        {previewSavingsTL > 0 && (
                          <div className="bg-slate-900 text-white p-4 rounded-2xl flex items-center justify-between">
                            <div>
                              <p className="text-[10px] font-black text-primary uppercase tracking-widest mb-1">Öğrenci Görünümü</p>
                              <div className="flex items-baseline gap-2">
                                <span className="text-sm text-slate-400 line-through font-bold">
                                  {formatTRY(formData.original_price)}
                                </span>
                                <ArrowRight size={12} className="text-primary" />
                                <span className="text-xl font-black text-primary">
                                  {formatTRY(formData.discounted_price)}
                                </span>
                              </div>
                            </div>
                            <div className="text-right">
                              <span className="inline-block bg-emerald-500/20 text-emerald-300 text-xs font-black px-2.5 py-1 rounded-xl">
                                %{previewSavingsPct} İndirim
                              </span>
                              <p className="text-[10px] text-slate-400 font-bold mt-1">
                                {formatTRY(previewSavingsTL)} kazanç
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Toggles */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-100 rounded-2xl">
                        <div>
                          <p className="font-bold text-slate-900 text-sm">Aktif Olarak Yayınla</p>
                          <p className="text-[10px] text-slate-400 font-medium mt-0.5">Öğrenciler bu fırsatı hemen görebilsin</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, is_active: !formData.is_active })}
                          className={`w-13 h-7 rounded-full relative transition-colors px-1 ${formData.is_active ? 'bg-emerald-500' : 'bg-slate-200'}`}
                          style={{ width: '52px' }}
                        >
                          <div className={`w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${formData.is_active ? 'translate-x-6' : 'translate-x-0'}`} />
                        </button>
                      </div>

                      <div className="flex items-center justify-between p-4 bg-amber-50/60 border border-amber-200/60 rounded-2xl">
                        <div>
                          <p className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                            <Star size={14} className="text-amber-500 fill-amber-500" />
                            Vitrinde Öne Çıkar
                          </p>
                          <p className="text-[10px] text-slate-500 font-medium mt-0.5">Mekan kartında ilk gösterilecek ana fırsat olsun</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, is_featured: !formData.is_featured })}
                          className={`h-7 rounded-full relative transition-colors px-1 ${formData.is_featured ? 'bg-amber-500' : 'bg-slate-200'}`}
                          style={{ width: '52px' }}
                        >
                          <div className={`w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${formData.is_featured ? 'translate-x-6' : 'translate-x-0'}`} />
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 flex gap-3">
                      <button
                        type="button"
                        onClick={() => setShowForm(false)}
                        className="flex-1 px-4 py-4 rounded-2xl text-sm font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
                      >
                        İptal
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 bg-slate-900 text-white px-6 py-4 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-slate-800 transition-all disabled:opacity-50"
                      >
                        {loading ? <Loader2 className="animate-spin" size={20} /> : <Sparkles size={20} />}
                        {editingDiscount ? 'Değişiklikleri Kaydet' : 'İndirimi Yayınla'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManageDiscounts;
