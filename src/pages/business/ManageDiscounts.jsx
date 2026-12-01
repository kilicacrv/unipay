import React, { useState, useEffect } from 'react';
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
  ArrowRight
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { findBusinessVenue } from '../../lib/businessVenue';
import {
  calculateSavingsPercent,
  formatTRY,
  isPriceDiscount,
  getDiscountRate
} from '../../lib/discountFormat';

const DISCOUNT_TEMPLATES = [
  {
    id: 'classic',
    icon: Star,
    label: 'Öğrenci Klasiği',
    title: 'Tüm Menüde Geçerli Öğrenci İndirimi',
    discount_type: 'percentage',
    rate: 15,
    color: 'bg-emerald-100 text-emerald-600'
  },
  {
    id: 'coffee-price',
    icon: Coffee,
    label: 'Öğrenci Kahvesi',
    title: 'Seçili Kahvelerde Öğrenci Fiyatı',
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
    discount_type: 'price',
    original_price: 260,
    discounted_price: 185,
    color: 'bg-rose-100 text-rose-600'
  },
  {
    id: 'bring-friend',
    icon: Users,
    label: 'Mutlu Saatler',
    title: 'Sabah 08:00 - 11:00 Arası Tüm Menüde İndirim',
    discount_type: 'percentage',
    rate: 20,
    color: 'bg-blue-100 text-blue-600'
  }
];

const INITIAL_FORM = {
  title: '',
  discount_type: 'percentage',
  rate: '',
  original_price: '',
  discounted_price: '',
  is_active: true
};

const ManageDiscounts = () => {
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [discounts, setDiscounts] = useState([]);
  const [venueId, setVenueId] = useState(null);
  const [fetching, setFetching] = useState(true);
  const [success, setSuccess] = useState(false);
  const [formError, setFormError] = useState('');
  const [formData, setFormData] = useState(INITIAL_FORM);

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
      .order('created_at', { ascending: false });
    if (!error && data) setDiscounts(data);
    setFetching(false);
  };

  const applyTemplate = (t) => {
    setFormError('');
    if (t.discount_type === 'price') {
      setFormData({
        ...formData,
        title: t.title,
        discount_type: 'price',
        rate: '',
        original_price: String(t.original_price),
        discounted_price: String(t.discounted_price)
      });
    } else {
      setFormData({
        ...formData,
        title: t.title,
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

    let payload = {
      title: formData.title.trim(),
      is_active: formData.is_active,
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

      const calculatedRate = calculateSavingsPercent(orig, disc);
      payload = {
        ...payload,
        original_price: orig,
        discounted_price: disc,
        rate: calculatedRate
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
      const { error } = await supabase.from('discounts').insert(payload);
      if (error) {
        if (error.message?.includes('discount_type') || error.message?.includes('original_price')) {
          throw new Error('Veritabanında fiyat sütunları eksik. Lütfen Supabase üzerinde setup_discounts_upgrade.sql dosyasını çalıştırın.');
        }
        throw error;
      }

      setSuccess(true);
      setTimeout(() => {
        setSuccess(false);
        setShowForm(false);
        setFormData(INITIAL_FORM);
        fetchDiscounts(venueId);
      }, 1500);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleActive = async (discount) => {
    const { error } = await supabase
      .from('discounts')
      .update({ is_active: !discount.is_active })
      .eq('id', discount.id);
    if (error) {
      alert('Durum güncellenemedi: ' + error.message);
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
          <h1 className="text-2xl font-bold text-slate-900 mb-1">Sabit İndirimlerim</h1>
          <p className="text-slate-500 font-medium text-sm">Yüzde (%) veya önceki/yeni fiyat (₺) bazlı indirimlerinizi yönetin.</p>
        </div>
        <button
          onClick={() => {
            setFormError('');
            setShowForm(true);
          }}
          className="bg-slate-900 text-white px-6 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors shadow-sm"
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {discounts.map((discount) => {
            const priceBased = isPriceDiscount(discount);
            const pct = getDiscountRate(discount);

            return (
              <div key={discount.id} className="bg-white rounded-[2.5rem] border border-slate-200 overflow-hidden shadow-sm group hover:shadow-xl transition-all flex flex-col">
                <div className="p-8 bg-slate-900 relative overflow-hidden flex-1">
                  <div className="relative z-10">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <p className="text-[10px] font-black text-primary/80 uppercase tracking-widest">
                        {priceBased ? 'Özel Fiyat Fırsatı' : 'Öğrenciye Özel'}
                      </p>
                      {priceBased && pct > 0 && (
                        <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-400/20 text-[10px] font-black px-2 py-0.5 rounded-full">
                          %{pct} TASARRUF
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-white text-lg leading-tight mb-5">{discount.title}</h3>

                    {priceBased ? (
                      <div className="flex items-baseline gap-3 flex-wrap">
                        <span className="text-lg font-bold text-slate-400 line-through decoration-rose-400/80 decoration-2">
                          {formatTRY(discount.original_price)}
                        </span>
                        <ArrowRight size={16} className="text-primary shrink-0" />
                        <span className="text-4xl font-black text-primary tracking-tighter leading-none">
                          {formatTRY(discount.discounted_price)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-4xl font-black text-white tracking-tighter leading-none">
                        %{pct}
                      </span>
                    )}
                  </div>
                  <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-primary/10 rounded-full blur-2xl" />
                </div>
                <div className="p-6 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => toggleActive(discount)}
                      className={`w-12 h-6 rounded-full relative transition-colors ${discount.is_active ? 'bg-emerald-500' : 'bg-slate-200'}`}
                    >
                      <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm transition-all ${discount.is_active ? 'left-7' : 'left-1'}`} />
                    </button>
                    <span className={`text-xs font-black uppercase tracking-widest ${discount.is_active ? 'text-emerald-600' : 'text-slate-400'}`}>
                      {discount.is_active ? 'Aktif' : 'Pasif'}
                    </span>
                  </div>
                  <button
                    onClick={() => deleteDiscount(discount.id)}
                    className="w-10 h-10 bg-rose-50 text-rose-400 rounded-xl flex items-center justify-center hover:bg-rose-500 hover:text-white transition-all"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Empty State */}
          {!fetching && discounts.length === 0 && venueId && (
            <div className="col-span-full py-20 text-center">
              <div className="text-center py-20 bg-white rounded-2xl border border-slate-200 border-dashed">
                <Tag size={48} className="mx-auto text-slate-300 mb-4" />
                <h3 className="text-lg font-bold text-slate-900 mb-2">Henüz İndirim Yok</h3>
                <p className="text-slate-400 font-medium text-sm mb-6">İlk indiriminizi oluşturun, öğrencilere özel avantajlar sunun.</p>
                <button
                  onClick={() => setShowForm(true)}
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

            <div className="p-6 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white/80 backdrop-blur-md z-10">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Tag size={20} className="text-primary" /> Yeni İndirim
              </h2>
              <button onClick={() => setShowForm(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar p-6 md:p-8">
              {success ? (
                <div className="text-center py-10">
                  <div className="w-16 h-16 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4">
                    <CheckCircle size={32} />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 mb-2">Başarılı!</h3>
                  <p className="text-slate-500 font-medium">İndiriminiz anında yayına alındı.</p>
                </div>
              ) : (
                <div className="space-y-6">

                  {/* Templates Section */}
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

                  {/* Discount Type Switcher */}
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

                  {formError && (
                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-rose-700 text-xs font-bold">
                      <AlertCircle size={16} className="shrink-0 mt-0.5" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-5">
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">İndirim Başlığı / Ürün Adı</label>
                      <input
                        type="text"
                        required
                        className="w-full px-5 py-4 rounded-2xl bg-slate-50 border border-slate-100 focus:border-primary/30 focus:ring-4 focus:ring-primary/10 font-bold text-slate-900 outline-none transition-all"
                        placeholder={
                          formData.discount_type === 'price'
                            ? 'Örn: Ice Latte veya Tavuk Burger Menü'
                            : 'Örn: Tüm Kahvelerde Geçerli İndirim'
                        }
                        value={formData.title}
                        onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      />
                    </div>

                    {formData.discount_type === 'percentage' ? (
                      <div>
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">İndirim Oranı (%)</label>
                        <div className="relative">
                          <span className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">%</span>
                          <input
                            type="number"
                            required
                            min="1"
                            max="100"
                            className="w-full pl-10 pr-5 py-4 rounded-2xl bg-slate-50 border border-slate-100 focus:border-primary/30 focus:ring-4 focus:ring-primary/10 font-bold text-slate-900 outline-none transition-all"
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
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Önceki Fiyat (₺)</label>
                            <div className="relative">
                              <input
                                type="number"
                                step="0.01"
                                min="1"
                                required
                                className="w-full pl-4 pr-9 py-4 rounded-2xl bg-slate-50 border border-slate-100 focus:border-primary/30 focus:ring-4 focus:ring-primary/10 font-bold text-slate-900 outline-none transition-all"
                                placeholder="Örn: 150"
                                value={formData.original_price}
                                onChange={(e) => setFormData({ ...formData, original_price: e.target.value })}
                              />
                              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">₺</span>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Öğrenci Fiyatı (₺)</label>
                            <div className="relative">
                              <input
                                type="number"
                                step="0.01"
                                min="1"
                                required
                                className="w-full pl-4 pr-9 py-4 rounded-2xl bg-slate-50 border border-slate-100 focus:border-primary/30 focus:ring-4 focus:ring-primary/10 font-bold text-emerald-700 outline-none transition-all"
                                placeholder="Örn: 99"
                                value={formData.discounted_price}
                                onChange={(e) => setFormData({ ...formData, discounted_price: e.target.value })}
                              />
                              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-emerald-600 font-bold text-sm">₺</span>
                            </div>
                          </div>
                        </div>

                        {/* Live Preview Card */}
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

                    <div className="flex items-center justify-between p-5 bg-slate-50 border border-slate-100 rounded-2xl">
                      <div>
                        <p className="font-bold text-slate-900 text-sm">Hemen Yayınla</p>
                        <p className="text-[10px] text-slate-400 font-medium mt-0.5">Ekledikten sonra anında aktif olsun</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, is_active: !formData.is_active })}
                        className={`w-14 h-7 rounded-full relative transition-colors ${formData.is_active ? 'bg-emerald-500' : 'bg-slate-200'}`}
                      >
                        <div className={`absolute top-1 w-5 h-5 bg-white rounded-full shadow-sm transition-all ${formData.is_active ? 'left-8' : 'left-1'}`} />
                      </button>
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
                        İndirimi Yayınla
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
