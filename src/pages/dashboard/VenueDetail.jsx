import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ChevronLeft, Star, MapPin, Smartphone, AtSign, Clock, Tag, Navigation, Share2, Loader2, Heart, MessageSquare, Send, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { isPriceDiscount, formatTRY, getDiscountRate } from '../../lib/discountFormat';
import { getVenueMapsUrl } from '../../lib/mapsUrl';

const VenueDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [venue, setVenue] = useState(null);
  const [discounts, setDiscounts] = useState([]);
  const [isFavorite, setIsFavorite] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [hasVisited, setHasVisited] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '' });
  const [lightboxImage, setLightboxImage] = useState(null);

  useEffect(() => {
    fetchVenueDetails();
  }, [id]);

  const fetchVenueDetails = async () => {
    setLoading(true);
    // Fetch Venue
    const { data: venueData, error: venueError } = await supabase
      .from('venues')
      .select('*')
      .eq('id', id)
      .single();

    if (!venueError) setVenue(venueData);

    // Fetch Discounts
    const { data: discountData, error: discountError } = await supabase
      .from('discounts')
      .select('*')
      .eq('venue_id', id)
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (!discountError && discountData) {
      const sorted = [...discountData].sort((a, b) =>
        Boolean(b.is_featured) === Boolean(a.is_featured) ? 0 : b.is_featured ? 1 : -1
      );
      setDiscounts(sorted);
    }

    // Fetch Reviews
    const { data: revData } = await supabase
      .from('reviews')
      .select('*')
      .eq('venue_id', id)
      .order('created_at', { ascending: false });
    if (revData) setReviews(revData);

    // Fetch Favorite Status & Visit Status
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setCurrentUser(user);
      const { data: favData } = await supabase
        .from('favorites')
        .select('*')
        .eq('user_id', user.id)
        .eq('venue_id', id)
        .single();
      setIsFavorite(!!favData);

      const { data: visitData } = await supabase
        .from('visits')
        .select('id')
        .eq('user_id', user.id)
        .eq('venue_id', id)
        .eq('status', 'onaylandi')
        .limit(1);
      
      setHasVisited(visitData && visitData.length > 0);
    } else {
      setCurrentUser(null);
    }

    setLoading(false);
  };

  const toggleFavorite = async () => {
    if (!currentUser) {
      alert('Favorilere eklemek için Kampüs Pay\'e giriş yapmalısınız.');
      navigate('/kayit');
      return;
    }

    if (isFavorite) {
      await supabase.from('favorites').delete().eq('user_id', currentUser.id).eq('venue_id', id);
      setIsFavorite(false);
    } else {
      await supabase.from('favorites').insert({ user_id: currentUser.id, venue_id: id });
      setIsFavorite(true);
    }
  };

  const handleSubmitReview = async () => {
    if (!reviewForm.rating) return;
    
    await supabase.from('reviews').insert({
      venue_id: id,
      user_id: currentUser.id,
      rating: reviewForm.rating,
      comment: reviewForm.comment
    });
    
    setShowReviewForm(false);
    setReviewForm({ rating: 5, comment: '' });
    fetchVenueDetails(); // Refresh details
  };

  const averageRating = reviews.length > 0 
    ? (reviews.reduce((acc, curr) => acc + curr.rating, 0) / reviews.length).toFixed(1)
    : venue?.rating || '5.0';

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center">
        <Loader2 className="animate-spin text-slate-900 mb-4" size={40} />
        <p className="text-xs font-black uppercase tracking-widest text-slate-400">Detaylar Yükleniyor...</p>
      </div>
    );
  }

  if (!venue) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center">
        <p className="text-slate-500 font-bold mb-4">Mekan bulunamadı.</p>
        <button onClick={() => navigate(-1)} className="text-primary font-bold underline">Geri Dön</button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28 font-sans">
      {/* Top Action Bar */}
      <div className="sticky top-0 z-30 bg-white/90 backdrop-blur-xl border-b border-slate-100">
        <div className="max-w-lg mx-auto px-4 py-3 flex justify-between items-center">
          <button
            onClick={() => navigate(-1)}
            className="w-10 h-10 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-800 hover:bg-slate-200 transition-all"
            title="Geri Dön"
          >
            <ChevronLeft size={22} />
          </button>
          <span className="text-xs font-black text-slate-900 uppercase tracking-widest truncate px-3">
            {venue.name}
          </span>
          <div className="flex gap-2">
            <button
              onClick={toggleFavorite}
              className={`w-10 h-10 rounded-2xl flex items-center justify-center border transition-all ${
                isFavorite
                  ? 'bg-rose-500 text-white border-rose-500 shadow-md shadow-rose-500/20'
                  : 'bg-slate-100 text-slate-700 border-slate-200/60 hover:bg-rose-50 hover:text-rose-500'
              }`}
              title="Favorilere Ekle"
            >
              <Heart size={18} fill={isFavorite ? 'currentColor' : 'none'} strokeWidth={2.5} />
            </button>
            <button
              onClick={() => {
                if (navigator.share) {
                  navigator.share({ title: venue.name, url: window.location.href }).catch(() => {});
                } else {
                  navigator.clipboard?.writeText(window.location.href);
                }
              }}
              className="w-10 h-10 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-700 border border-slate-200/60 hover:bg-slate-200 transition-all"
              title="Paylaş"
            >
              <Share2 size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Prominent Natural-Ratio Venue Showcase */}
      <div className="max-w-lg mx-auto px-4 pt-5">
        <div className="bg-white rounded-[2rem] border border-slate-200/80 shadow-[0_14px_40px_rgba(15,23,42,0.07)] overflow-hidden">
          <div
            onClick={() => venue.image_url && setLightboxImage({ src: venue.image_url, title: venue.name })}
            className="w-full bg-white flex items-center justify-center overflow-hidden cursor-zoom-in border-b border-slate-100"
          >
            <img
              src={venue.image_url || 'https://via.placeholder.com/800x600?text=Mekan'}
              className="w-full h-auto max-h-[440px] object-contain mx-auto block transition-transform duration-500 hover:scale-[1.015]"
              alt={venue.name}
            />
          </div>

          <div className="p-6">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="bg-primary text-dark text-[10px] font-black px-2.5 py-1 rounded-lg uppercase tracking-widest">
                  {venue.category}
                </span>
                <div className="inline-flex items-center gap-1 bg-amber-50 border border-amber-200/60 text-amber-600 px-2.5 py-1 rounded-lg">
                  <Star size={12} fill="currentColor" />
                  <span className="text-[11px] font-black">{averageRating}</span>
                </div>
              </div>
              {discounts.length > 0 && (
                <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2.5 py-1 rounded-lg uppercase tracking-wider">
                  {discounts.length} Aktif Fırsat
                </span>
              )}
            </div>
            <h1 className="text-3xl font-black text-slate-900 tracking-tighter leading-tight mb-2">{venue.name}</h1>
            <p className="text-xs text-slate-500 font-semibold flex items-center gap-1.5 leading-relaxed">
              <MapPin size={13} className="text-slate-400 shrink-0" />
              {venue.address || 'Bosna Hersek Mahallesi, Konya'}
            </p>
          </div>
        </div>
      </div>

      <main className="p-4 pt-6 space-y-8 max-w-lg mx-auto">
        {/* Actions Row */}
        <div className="flex gap-3 overflow-x-auto no-scrollbar py-1">
          <button 
            onClick={() => {
              const url = getVenueMapsUrl(venue);
              if (url) window.open(url, '_blank');
            }}
            className="flex-1 min-w-[140px] bg-primary text-dark py-4 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(255,214,0,0.3)] hover:brightness-95 transition-all"
          >
            <Navigation size={18} strokeWidth={2.5} /> Yol Tarifi
          </button>
          {venue.phone && (
            <button 
              onClick={() => window.open(`tel:${venue.phone}`, '_self')}
              className="w-14 h-14 bg-white text-slate-900 rounded-2xl flex items-center justify-center border border-slate-200 shadow-sm active:scale-90 transition-all shrink-0"
            >
              <Smartphone size={20} />
            </button>
          )}
          {venue.instagram && (
            <button 
              onClick={() => window.open(`https://instagram.com/${venue.instagram.replace('@', '')}`, '_blank')}
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-sm active:scale-90 transition-all shrink-0 bg-gradient-to-tr from-yellow-400 via-rose-500 to-purple-600"
            >
              <AtSign size={20} />
            </button>
          )}
        </div>

        {/* Discounts Section */}
        <section>
          <div className="flex justify-between items-center mb-4 px-1">
            <h2 className="text-lg font-black text-slate-900 tracking-tight uppercase flex items-center gap-2">
              <div className="w-2.5 h-2.5 bg-primary rounded-full" />
              Aktif İndirimler
            </h2>
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{discounts.length} FIRSAT</span>
          </div>
          <div className="space-y-5">
            {discounts.length > 0 ? discounts.map(discount => {
              const priceBased = isPriceDiscount(discount);
              const pct = getDiscountRate(discount);
              return (
                <div
                  key={discount.id}
                  className={`group bg-white rounded-[2rem] border shadow-[0_10px_32px_rgba(15,23,42,0.06)] overflow-hidden transition-all ${
                    discount.is_featured ? 'border-primary ring-2 ring-primary/25' : 'border-slate-200/80'
                  }`}
                >
                  {discount.image_url && (
                    <div
                      onClick={() => setLightboxImage({ src: discount.image_url, title: discount.title })}
                      className="relative w-full bg-white border-b border-slate-100 overflow-hidden cursor-zoom-in"
                    >
                      <img
                        src={discount.image_url}
                        alt={discount.title}
                        className="w-full h-auto max-h-[380px] object-contain mx-auto block group-hover:scale-[1.015] transition-transform duration-500"
                      />
                      {discount.is_featured && (
                        <span className="absolute top-3 left-3 bg-primary text-slate-950 text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full shadow-md">
                          Öne Çıkan Fırsat
                        </span>
                      )}
                      {priceBased && pct > 0 && (
                        <span className="absolute top-3 right-3 bg-emerald-500 text-white text-[10px] font-black px-3 py-1 rounded-full shadow-md">
                          %{pct} TASARRUF
                        </span>
                      )}
                    </div>
                  )}

                  <div className="p-5 flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                        <p className="text-[10px] font-black text-amber-600 uppercase tracking-widest">
                          {priceBased ? 'Öğrenciye Özel Fiyat' : 'Öğrenciye Özel İndirim'}
                        </p>
                        {!discount.image_url && discount.is_featured && (
                          <span className="bg-primary text-slate-950 text-[9px] font-black px-2 py-0.5 rounded-full">
                            ÖNE ÇIKAN
                          </span>
                        )}
                        {!discount.image_url && priceBased && pct > 0 && (
                          <span className="bg-emerald-100 text-emerald-700 text-[9px] font-black px-2 py-0.5 rounded-full">
                            %{pct} TASARRUF
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-black text-slate-900 tracking-tight leading-snug">
                        {discount.title}
                      </h3>
                      {discount.description && (
                        <p className="text-xs text-slate-600 font-medium leading-relaxed mt-2">
                          {discount.description}
                        </p>
                      )}
                    </div>
                    <div className="bg-slate-900 text-white px-4 py-3 rounded-2xl text-right shrink-0 shadow-md">
                      {priceBased ? (
                        <>
                          <p className="text-[11px] font-bold text-slate-400 line-through decoration-rose-400/90 leading-none mb-1">
                            {formatTRY(discount.original_price)}
                          </p>
                          <p className="text-2xl font-black text-primary leading-none">
                            {formatTRY(discount.discounted_price)}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-2xl font-black text-primary leading-none">%{pct}</p>
                          <p className="text-[8px] font-black text-white/60 uppercase tracking-widest mt-1">İNDİRİM</p>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            }) : (
              <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center">
                <p className="text-sm font-bold text-slate-400">Bu mekan için şu an aktif bir indirim bulunmuyor.</p>
              </div>
            )}
          </div>
        </section>

        {/* Info Section */}
        <section className="space-y-6">
          <h2 className="text-lg font-black text-slate-900 tracking-tight uppercase flex items-center gap-2">
            <div className="w-2 h-2 bg-slate-200 rounded-full" />
            İletişim & Konum
          </h2>
          <div className="bg-slate-50 rounded-[2.5rem] p-8 space-y-6 border border-slate-100 shadow-inner">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-slate-400 shadow-sm shrink-0">
                <MapPin size={20} />
              </div>
              <div>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Adres</p>
                <p className="text-sm font-bold text-slate-600 leading-relaxed">{venue.address}</p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-slate-400 shadow-sm shrink-0">
                <Clock size={20} />
              </div>
              <div>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Çalışma Saatleri</p>
                <p className="text-sm font-bold text-slate-600">Her gün: <span className="text-slate-900">{venue.hours}</span></p>
              </div>
            </div>
          </div>
        </section>

        {/* Reviews Section */}
        <section className="space-y-6 pt-4">
          <div className="flex justify-between items-center mb-2">
            <h2 className="text-lg font-black text-slate-900 tracking-tight uppercase flex items-center gap-2">
              <div className="w-2 h-2 bg-slate-900 rounded-full" />
              Öğrenci Yorumları
            </h2>
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{reviews.length} YORUM</span>
          </div>

          {hasVisited && !showReviewForm && (
            <button 
              onClick={() => setShowReviewForm(true)}
              className="w-full bg-slate-100 text-slate-900 py-4 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-200 transition-colors mb-6"
            >
              <MessageSquare size={18} /> Değerlendirme Yaz
            </button>
          )}

          {showReviewForm && (
            <div className="bg-slate-900 rounded-[2.5rem] p-6 text-white mb-6 relative overflow-hidden animate-in slide-in-from-top-4 duration-300">
              <button onClick={() => setShowReviewForm(false)} className="absolute top-4 right-4 text-white/50 hover:text-white">
                <X size={20} />
              </button>
              <h3 className="text-sm font-black uppercase tracking-widest mb-4">Puanınız</h3>
              <div className="flex gap-2 mb-6">
                {[1,2,3,4,5].map(star => (
                  <Star 
                    key={star} 
                    size={28} 
                    className={`cursor-pointer transition-colors ${reviewForm.rating >= star ? 'text-amber-500' : 'text-white/20'}`} 
                    fill={reviewForm.rating >= star ? "currentColor" : "none"}
                    onClick={() => setReviewForm({...reviewForm, rating: star})}
                  />
                ))}
              </div>
              <textarea 
                placeholder="Mekan hakkında ne düşünüyorsunuz?"
                className="w-full bg-white/10 border border-white/10 rounded-2xl p-4 text-sm text-white placeholder-white/40 focus:outline-none focus:border-primary mb-4 min-h-[100px]"
                value={reviewForm.comment}
                onChange={(e) => setReviewForm({...reviewForm, comment: e.target.value})}
              />
              <button 
                onClick={handleSubmitReview}
                className="w-full bg-primary text-dark py-4 rounded-xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:brightness-110 transition-all"
              >
                <Send size={16} /> Gönder
              </button>
            </div>
          )}

          <div className="space-y-4">
            {reviews.length > 0 ? reviews.map(review => (
              <div key={review.id} className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm">
                <div className="flex justify-between items-start mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 bg-emerald-50 rounded-full flex items-center justify-center">
                      <Star size={14} className="text-emerald-500" fill="currentColor" />
                    </div>
                    <div>
                      <p className="text-xs font-black text-slate-900">Doğrulanmış Öğrenci</p>
                      <p className="text-[10px] text-slate-400 font-bold">{new Date(review.created_at).toLocaleDateString('tr-TR')}</p>
                    </div>
                  </div>
                  <div className="flex text-amber-500">
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} size={12} fill={i < review.rating ? "currentColor" : "none"} className={i < review.rating ? "" : "text-slate-200"} />
                    ))}
                  </div>
                </div>
                {review.comment && (
                  <p className="text-sm text-slate-600 leading-relaxed font-medium">{review.comment}</p>
                )}
              </div>
            )) : (
              <div className="text-center py-10 bg-slate-50 rounded-3xl border border-slate-100">
                <MessageSquare size={32} className="mx-auto text-slate-300 mb-3" />
                <p className="text-xs font-black text-slate-500 uppercase tracking-widest">Henüz Yorum Yok</p>
                <p className="text-[10px] font-bold text-slate-400 mt-1">İlk yorumu yapan sen ol!</p>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Fullscreen Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute top-6 right-6 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
            title="Kapat"
          >
            <X size={22} />
          </button>
          <img
            src={lightboxImage.src}
            alt={lightboxImage.title || ''}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[82vh] w-auto h-auto object-contain rounded-3xl bg-white shadow-2xl"
          />
          {lightboxImage.title && (
            <p className="mt-4 text-sm font-bold text-white/90 text-center px-4">{lightboxImage.title}</p>
          )}
        </div>
      )}

      {/* Floating CTA */}
      <div className="fixed bottom-8 inset-x-6 z-50 max-w-lg mx-auto">
        <button 
          onClick={() => {
            if (!currentUser) {
              alert('İndirimi kullanmak için Kampüs Pay\'e ücretsiz kayıt olun.');
              navigate('/kayit');
            } else {
              const searchParams = new URLSearchParams(location.search);
              const ref = searchParams.get('ref');
              navigate(`/dashboard/scan${ref ? `?ref=${ref}` : ''}`);
            }
          }}
          className="w-full bg-slate-950 text-white py-5 rounded-[2.5rem] font-black text-sm uppercase tracking-widest shadow-2xl flex items-center justify-center gap-3 active:scale-95 transition-all border border-white/10 group"
        >
          <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center group-hover:bg-primary/20 transition-all">
            <Tag size={20} className="text-primary" strokeWidth={2.5} />
          </div>
          Hemen İndirimini Al
        </button>
      </div>
    </div>
  );
};

export default VenueDetail;
