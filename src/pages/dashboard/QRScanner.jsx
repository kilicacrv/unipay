import React, { useEffect, useState, useRef } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X, CheckCircle, Loader2, AlertTriangle, Zap, Camera, RefreshCw, Tag, ChevronRight } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { logSystemEvent } from '../../lib/logger';
import { formatDiscountBadge, formatDiscountShort, isPriceDiscount, formatTRY, getDiscountRate } from '../../lib/discountFormat';

const QRScanner = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [scanResult, setScanResult] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState(null);
  const [earnedPoints, setEarnedPoints] = useState(0);
  const [confirmCode] = useState(Math.floor(Math.random() * 900000 + 100000));
  const [visitId, setVisitId] = useState(null);
  const [status, setStatus] = useState(null); // 'bekliyor', 'onaylandi', 'reddedildi'
  const [businessName, setBusinessName] = useState(null);
  const [venueId, setVenueId] = useState(null);
  const [discountRate, setDiscountRate] = useState(null);
  const [discountTitle, setDiscountTitle] = useState(null);
  const [discountImage, setDiscountImage] = useState(null);
  const [availableDiscounts, setAvailableDiscounts] = useState([]);
  const [pendingScanContext, setPendingScanContext] = useState(null); // { venue, bizQrData }
  const [scannerKey, setScannerKey] = useState(0);

  const [isVerifying, setIsVerifying] = useState(true);
  const html5QrCodeRef = useRef(null);
  const isHandlingScanRef = useRef(false);

  useEffect(() => {
    checkStudentVerification();
  }, []);

  const checkStudentVerification = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate('/login');
        return;
      }

      const { data: appData, error: appError } = await supabase
        .from('applications')
        .select('status, approved_at')
        .or(`auth_id.eq.${user.id},email.eq.${user.email}`)
        .limit(1)
        .maybeSingle();

      if (appError || !appData || appData.status !== 'onaylandi') {
        // Hiç başvurusu yoksa veya henüz onaylanmadıysa
        navigate('/dogrulama');
        return;
      }

      // 1 Yıllık Aktivasyon Kontrolü
      if (appData.approved_at) {
        const approvedDate = new Date(appData.approved_at);
        const oneYearAgo = new Date();
        oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

        if (approvedDate < oneYearAgo) {
          // Süresi dolmuş
          navigate('/dogrulama', { state: { expired: true } });
          return;
        }
      }

      setIsVerifying(false);
    } catch (err) {
      console.error('Doğrulama hatası:', err);
      navigate('/dashboard');
    }
  };

  useEffect(() => {
    if (isVerifying || scanResult || availableDiscounts.length > 0) return; // Doğrulama, seçim veya sonuç varken kamerayı açma

    isHandlingScanRef.current = false;
    let isMounted = true;

    const timer = setTimeout(() => {
      if (!isMounted) return;
      const readerEl = document.getElementById("reader");
      if (!readerEl) return;

      const html5QrCode = new Html5Qrcode("reader");
      html5QrCodeRef.current = html5QrCode;

      html5QrCode.start(
        { facingMode: "environment" },
        {
          fps: 10,
        },
        (result) => {
          if (isHandlingScanRef.current) return;
          const cleanResult = (result || '').trim();
          if (cleanResult.startsWith('unipay_biz_') || cleanResult.startsWith('unipay_flash_')) {
            isHandlingScanRef.current = true;
            html5QrCode.stop().catch(() => {});
            processMatch(cleanResult);
          } else {
            setError('Geçersiz QR Kod. Lütfen bir Kampüs Pay işletme kodu okutun.');
            setTimeout(() => setError(null), 3000);
          }
        },
        () => {
          // Sessiz tarama hatası
        }
      ).catch((err) => {
        console.error("Kamera başlatılamadı", err);
        setError("Kamera başlatılamadı. Lütfen kamera izinlerini kontrol edin.");
      });
    }, 400);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      if (html5QrCodeRef.current) {
        try {
          if (html5QrCodeRef.current.isScanning) {
            html5QrCodeRef.current.stop().catch(() => {});
          }
        } catch (e) {
          console.error(e);
        }
      }
    };
  }, [isVerifying, scannerKey, scanResult, availableDiscounts.length]);

  const restartScanner = () => {
    setError(null);
    setScanResult(null);
    setAvailableDiscounts([]);
    setPendingScanContext(null);
    setIsProcessing(false);
    isHandlingScanRef.current = false;
    setScannerKey((k) => k + 1);
  };

  useEffect(() => {
    if (!visitId) return;

    const channel = supabase
      .channel(`visit_${visitId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'visits',
          filter: `id=eq.${visitId}`
        },
        (payload) => {
          if (payload.new.status === 'onaylandi') {
            setStatus('onaylandi');
            setEarnedPoints(payload.new.campaign_id ? 30 : 10);
          } else if (payload.new.status === 'reddedildi') {
            setStatus('reddedildi');
            setError('İşletme indirimi reddetti.');
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [visitId]);

  const cancelVisit = async () => {
    if (visitId && status === 'bekliyor') {
      try {
        await supabase.from('visits').delete().eq('id', visitId);
      } catch (err) {
        console.error("Ziyaret silinemedi:", err);
      }
    }
    navigate('/dashboard');
  };

  const createVisitRecord = async ({ venue, bizQrData, selectedDiscount = null, campaign = null }) => {
    setIsProcessing(true);
    setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Giriş yapmanız gerekiyor.');

      const searchParams = new URLSearchParams(location.search);
      const ref = searchParams.get('ref');
      let notificationId = null;
      if (ref && ref.startsWith('notif_')) {
        notificationId = ref.replace('notif_', '');
      }

      const dLabel = campaign
        ? `%${campaign.rate}`
        : selectedDiscount
        ? formatDiscountBadge(selectedDiscount)
        : null;
      const dTitle = campaign
        ? campaign.title
        : selectedDiscount
        ? selectedDiscount.title || formatDiscountShort(selectedDiscount)
        : null;

      setDiscountRate(dLabel);
      setDiscountTitle(dTitle);
      setDiscountImage(selectedDiscount?.image_url || null);

      const basePayload = {
        student_id: user.id,
        user_id: user.id,
        business_id: venue.id,
        venue_id: venue.id,
        campaign_id: campaign?.id || null,
        business_qr: bizQrData,
        pin_code: confirmCode.toString(),
        status: 'bekliyor',
        notification_id: notificationId
      };

      const extendedPayload = {
        ...basePayload,
        discount_id: selectedDiscount?.id ? String(selectedDiscount.id) : null,
        discount_title: dTitle,
        discount_label: dLabel
      };

      let { data, error: insertError } = await supabase
        .from('visits')
        .insert(extendedPayload)
        .select()
        .single();

      // Eğer visits tablosuna henüz discount_id/title/label sütunları eklenmemişse temel kaydı at
      if (
        insertError &&
        (insertError.message?.includes('discount_id') ||
          insertError.message?.includes('discount_title') ||
          insertError.message?.includes('discount_label'))
      ) {
        const retry = await supabase
          .from('visits')
          .insert(basePayload)
          .select()
          .single();
        data = retry.data;
        insertError = retry.error;
      }

      if (insertError) throw insertError;

      setAvailableDiscounts([]);
      setPendingScanContext(null);
      setVisitId(data.id);
      setStatus('bekliyor');
      setScanResult(bizQrData);

      await logSystemEvent('qr_scan_pending', user.id, venue.id, {
        business_name: venue.name,
        discount_title: dTitle,
        discount_label: dLabel,
        qr_data: bizQrData,
        message: 'Öğrenci QR okuttu, onay bekliyor'
      });
    } catch (err) {
      console.error('Visit recording error:', err.message);
      setError('İşlem kaydedilemedi: ' + err.message);

      try {
        const { data: { user } } = await supabase.auth.getUser();
        await logSystemEvent('qr_scan_error', user?.id || null, venue?.id || null, {
          qr_data: bizQrData,
          error: err.message,
          message: 'QR okutma sırasında hata oluştu'
        });
      } catch (_) {}
    } finally {
      setIsProcessing(false);
    }
  };

  const processMatch = async (bizQrData) => {
    setIsProcessing(true);
    setError(null);

    let bizSlug = null;
    let matchedCampaign = null;

    try {
      if (bizQrData.startsWith('unipay_flash_')) {
        const campaignId = bizQrData.replace('unipay_flash_', '').trim();
        const now = new Date().toISOString();
        const { data: campaign, error: campErr } = await supabase
          .from('flash_campaigns')
          .select('id, venue_id, title, rate, expires_at')
          .eq('id', campaignId)
          .gt('expires_at', now)
          .maybeSingle();

        if (campErr || !campaign) {
          setError('Bu flaş kampanya geçersiz veya süresi dolmuş.');
          setIsProcessing(false);
          return;
        }
        bizSlug = campaign.venue_id;
        matchedCampaign = campaign;
      } else {
        bizSlug = bizQrData.replace('unipay_biz_', '').trim();
      }

      if (!bizSlug) {
        setError('Geçersiz QR Kod.');
        setIsProcessing(false);
        return;
      }

      // Mekan bilgisini getir (owner_id ile eşleşen eski QR'lar için de güvenli kontrol)
      let { data: venue } = await supabase
        .from('venues')
        .select('id, name')
        .eq('id', bizSlug)
        .maybeSingle();

      if (!venue) {
        try {
          const { data: byOwner } = await supabase
            .from('venues')
            .select('id, name')
            .eq('owner_id', bizSlug)
            .limit(1)
            .maybeSingle();
          if (byOwner) {
            venue = byOwner;
            bizSlug = byOwner.id;
          }
        } catch (_) {}
      }

      if (!venue) {
        setError('Bu QR koda ait kayıtlı bir işletme bulunamadı.');
        setIsProcessing(false);
        return;
      }

      setBusinessName(venue.name);
      setVenueId(venue.id);

      // Flaş kampanya ise direkt onaya geç
      if (matchedCampaign) {
        await createVisitRecord({ venue, bizQrData, campaign: matchedCampaign });
        return;
      }

      // Aktif tüm sabit indirimleri çek
      const { data: activeDiscounts, error: discountsError } = await supabase
        .from('discounts')
        .select('*')
        .eq('venue_id', venue.id)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (discountsError) {
        console.error('Discounts fetch error:', discountsError);
        setError('İndirim bilgisi doğrulanamadı: ' + discountsError.message);
        setIsProcessing(false);
        return;
      }

      if (!activeDiscounts || activeDiscounts.length === 0) {
        setError('Bu işletmede şu an aktif bir indirim bulunmamaktadır.');
        setIsProcessing(false);
        return;
      }

      // Tek aktif indirim varsa doğrudan onaya geç (hız korunsun)
      if (activeDiscounts.length === 1) {
        await createVisitRecord({
          venue,
          bizQrData,
          selectedDiscount: activeDiscounts[0]
        });
        return;
      }

      // Birden fazla aktif indirim varsa öğrenciye şık seçim ekranı sun
      const sorted = [...activeDiscounts].sort((a, b) =>
        b.is_featured === a.is_featured ? 0 : b.is_featured ? 1 : -1
      );
      setPendingScanContext({ venue, bizQrData });
      setAvailableDiscounts(sorted);
      setIsProcessing(false);
    } catch (err) {
      console.error('QR match error:', err.message);
      setError('İşlem sırasında hata oluştu: ' + err.message);
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col font-sans overflow-hidden bg-slate-950">
      {/* Premium Background Elements */}
      <div className="absolute inset-0 z-0">
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-primary/10 rounded-full blur-[100px] -translate-y-1/2 translate-x-1/3" />
        <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-emerald-500/10 rounded-full blur-[100px] translate-y-1/3 -translate-x-1/3" />
        <div className="absolute inset-0 bg-[url('https://kampuspay.com/logo.png')] bg-center bg-no-repeat bg-contain opacity-5 mix-blend-overlay" />
      </div>

      {/* Header */}
      <div className="p-6 flex items-center justify-between text-white relative z-20">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center backdrop-blur-md">
            <Zap size={16} className="text-primary fill-primary" />
          </div>
          <h2 className="font-black text-lg tracking-tight">KAMPÜS PAY</h2>
        </div>
        <button 
          onClick={cancelVisit} 
          className="w-10 h-10 bg-white/5 backdrop-blur-md border border-white/10 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-all"
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center p-6 relative z-10">
        {isVerifying ? (
          <div className="w-full flex flex-col items-center justify-center text-white">
            <Loader2 size={40} className="animate-spin mb-4" />
            <p className="text-sm font-bold tracking-widest uppercase opacity-70">Hesabınız Kontrol Ediliyor...</p>
          </div>
        ) : availableDiscounts.length > 0 && !scanResult ? (
          <div className="w-full max-w-md bg-white rounded-[2.5rem] p-6 shadow-2xl max-h-[80vh] flex flex-col animate-in zoom-in duration-300">
            <div className="text-center mb-4">
              <span className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-700 text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full mb-2">
                <Tag size={11} /> {businessName}
              </span>
              <h3 className="text-xl font-black text-slate-900 tracking-tight">Hangi Fırsatı Kullanacaksın?</h3>
              <p className="text-xs text-slate-500 font-medium mt-1">
                Kasiyere iletmek istediğin indirimi seç
              </p>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1 no-scrollbar">
              {availableDiscounts.map((disc) => {
                const priceBased = isPriceDiscount(disc);
                const pct = getDiscountRate(disc);
                return (
                  <button
                    key={disc.id}
                    type="button"
                    disabled={isProcessing}
                    onClick={() =>
                      createVisitRecord({
                        venue: pendingScanContext.venue,
                        bizQrData: pendingScanContext.bizQrData,
                        selectedDiscount: disc
                      })
                    }
                    className="w-full text-left bg-slate-50 hover:bg-amber-50/70 border border-slate-200 hover:border-primary rounded-2xl p-3 flex items-center gap-3.5 transition-all active:scale-[0.98] group"
                  >
                    <div className="w-20 h-20 rounded-2xl overflow-hidden bg-white border border-slate-200/80 p-1 shrink-0 flex items-center justify-center shadow-sm">
                      {disc.image_url ? (
                        <img src={disc.image_url} alt={disc.title} className="max-w-full max-h-full w-auto h-auto object-contain rounded-xl" />
                      ) : (
                        <Tag size={22} className="text-amber-500" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                        {priceBased ? (
                          <>
                            <span className="text-[11px] font-bold text-slate-400 line-through">
                              {formatTRY(disc.original_price)}
                            </span>
                            <span className="text-sm font-black text-emerald-600">
                              {formatTRY(disc.discounted_price)}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs font-black bg-slate-900 text-primary px-2 py-0.5 rounded-md">
                            %{pct} İNDİRİM
                          </span>
                        )}
                      </div>
                      <p className="font-black text-slate-900 text-sm leading-tight truncate">
                        {disc.title}
                      </p>
                      {disc.description && (
                        <p className="text-[11px] text-slate-500 font-medium line-clamp-2 mt-0.5 leading-snug">
                          {disc.description}
                        </p>
                      )}
                    </div>
                    <ChevronRight size={18} className="text-slate-300 group-hover:text-slate-900 shrink-0" />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={restartScanner}
              className="mt-4 w-full py-3 rounded-2xl bg-slate-100 text-slate-600 font-bold text-xs uppercase tracking-widest hover:bg-slate-200 transition-colors"
            >
              Vazgeç ve Tekrar Tara
            </button>
          </div>
        ) : !scanResult ? (
          <div className="w-full max-w-sm flex flex-col items-center">
            <div className="relative w-full aspect-square max-w-[300px] rounded-[2.5rem] p-2 bg-white/5 backdrop-blur-xl border border-white/10 shadow-2xl">
              <div id="reader" className="w-full h-full overflow-hidden rounded-[2rem] bg-black/40"></div>
              {/* Clean Scan Animation Overlay */}
              <div className="absolute inset-x-6 top-1/2 h-0.5 bg-primary/80 shadow-[0_0_20px_rgba(255,214,0,1)] animate-[scan_2s_infinite_ease-in-out] z-10" />
            </div>
            
            <div className="mt-12 text-center px-6">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-white/5 border border-white/10 mb-4 backdrop-blur-md">
                <div className="w-4 h-4 bg-primary rounded-full animate-pulse shadow-[0_0_15px_rgba(255,214,0,0.5)]" />
              </div>
              <p className="text-white/60 text-xs font-bold uppercase tracking-widest leading-relaxed">
                İndirim kodunu doğrulamak için<br/>işletmenin QR kodunu taratın
              </p>
            </div>
          </div>
        ) : status === 'bekliyor' ? (
          <div className="bg-white w-full max-w-sm rounded-[3rem] p-8 text-center shadow-2xl animate-in zoom-in duration-300 border border-slate-100 flex flex-col items-center">
            <div className="w-20 h-20 bg-amber-50 rounded-full flex items-center justify-center mx-auto mb-6 relative">
              <Loader2 size={40} className="text-amber-500 animate-spin" />
              <div className="absolute inset-0 border-4 border-amber-100/50 rounded-full" />
            </div>
            <h3 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">Kasiyer Onayı Bekleniyor</h3>
            {businessName && (
              <div className="w-full bg-amber-50 border border-amber-200/70 rounded-2xl p-3 mb-4 flex items-center gap-3 text-left">
                {discountImage ? (
                  <div className="w-14 h-14 rounded-xl bg-white border border-amber-200/70 p-1 flex items-center justify-center shrink-0">
                    <img src={discountImage} alt="" className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg" />
                  </div>
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-slate-900 text-primary flex items-center justify-center shrink-0">
                    <Tag size={18} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[10px] font-black text-amber-700 uppercase tracking-wider truncate">
                    {businessName} {discountRate ? `• ${discountRate}` : ''}
                  </p>
                  {discountTitle && (
                    <p className="text-xs font-bold text-slate-900 truncate">{discountTitle}</p>
                  )}
                </div>
              </div>
            )}
            <p className="text-slate-500 text-sm font-medium px-4 leading-relaxed mb-6">
              Lütfen aşağıdaki kodu kasa görevlisine gösterin.
            </p>
            
            <div className="bg-slate-50 w-full p-6 rounded-[2rem] border-2 border-slate-100 mb-6">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Onay Kodunuz</p>
              <p className="text-5xl font-black tracking-widest text-slate-900">{confirmCode}</p>
            </div>
            
            <button 
              onClick={cancelVisit}
              className="text-xs font-bold text-slate-400 hover:text-slate-600 transition-colors underline"
            >
              Vazgeç ve Çık
            </button>
          </div>
        ) : status === 'reddedildi' ? (
          <div className="bg-white w-full max-w-sm rounded-[3rem] p-8 text-center shadow-2xl animate-in zoom-in duration-300 border border-rose-100">
            <div className="w-20 h-20 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-6">
              <AlertTriangle size={40} className="text-rose-500" />
            </div>
            <h3 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">İşlem Reddedildi</h3>
            <p className="text-slate-500 text-sm font-medium px-4 leading-relaxed mb-8">
              Kasiyer indirimi onaylamadı.
            </p>
            <button 
              onClick={() => navigate('/dashboard')}
              className="w-full bg-slate-900 text-white py-4 rounded-[1.5rem] font-black text-sm uppercase tracking-widest hover:bg-slate-800 transition-all shadow-xl"
            >
              Panoya Dön
            </button>
          </div>
        ) : (
          <div className="fixed inset-0 bg-emerald-500 flex flex-col items-center justify-center p-8 text-center animate-in fade-in duration-500 z-[110]">
            <div className="bg-white/20 backdrop-blur-lg w-24 h-24 rounded-full flex items-center justify-center mb-8 text-white shadow-2xl animate-bounce">
              <CheckCircle size={56} strokeWidth={3} />
            </div>
            
            <div className="space-y-4 max-w-sm">
              <h3 className="text-4xl font-black text-white tracking-tight">TEBRİKLER!</h3>
              <div className="h-1 w-20 bg-white/30 mx-auto rounded-full" />
              <p className="text-xl font-bold text-white leading-tight">
                Kampüs Pay <span className="underline decoration-white/40">{businessName ? businessName.toUpperCase() : scanResult.replace('unipay_biz_', '').split('_').join(' ').toUpperCase()}</span> işletmesinde indiriminiz onaylanmıştır!
              </p>
              <p className="text-emerald-100 text-sm font-medium opacity-90">
                Keyifli vakit geçirmenizi dileriz.
              </p>
            </div>

            {/* Points Earned Badge */}
            {earnedPoints > 0 && (
              <div className="mt-8 bg-white text-emerald-600 px-8 py-4 rounded-[2rem] flex items-center gap-3 shadow-2xl animate-in slide-in-from-bottom duration-500 delay-300">
                <div className="w-10 h-10 bg-emerald-50 rounded-xl flex items-center justify-center">
                  <Zap size={20} className="text-emerald-500" fill="currentColor" />
                </div>
                <div className="text-left">
                  <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400">Kazandığın Puan</p>
                  <p className="text-2xl font-black text-emerald-600 leading-none">+{earnedPoints} PUAN</p>
                </div>
              </div>
            )}

            <div className="mt-6 bg-white/10 p-5 rounded-[2rem] border border-white/10 w-full max-w-xs flex justify-between items-center px-8">
              <div className="text-left">
                <p className="text-[10px] font-black text-emerald-100 uppercase tracking-widest mb-1 opacity-70">Onay Kodu</p>
                <p className="text-white font-mono font-bold text-lg tracking-widest">#{confirmCode}</p>
              </div>
              <div className="h-8 w-px bg-white/20" />
              <div className="text-right">
                <p className="text-[10px] font-black text-emerald-100 uppercase tracking-widest mb-1 opacity-70">Durum</p>
                <p className="text-white font-bold text-sm tracking-widest uppercase text-emerald-300">ONAYLANDI</p>
              </div>
            </div>

            <button 
              onClick={() => navigate('/dashboard')}
              className="mt-8 w-full max-w-xs bg-white text-emerald-600 py-5 rounded-[1.5rem] font-black text-sm uppercase tracking-widest hover:bg-emerald-50 transition-all shadow-2xl active:scale-95"
            >
              TAMAM
            </button>

            <button 
              onClick={() => navigate('/dashboard/create-post', { state: { venueId, venueName: businessName, discountRate, visitId } })}
              className="mt-3 w-full max-w-xs bg-white/10 border border-white/20 text-white py-4 rounded-[1.5rem] font-bold text-sm flex items-center justify-center gap-2 hover:bg-white/20 transition-all active:scale-95 backdrop-blur-md"
            >
              <Camera size={18} />
              Deneyimini Paylaş
            </button>
            
            <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-3xl -mr-32 -mt-32" />
            <div className="absolute bottom-0 left-0 w-64 h-64 bg-white/10 rounded-full blur-3xl -ml-32 -mb-32" />
          </div>
        )}

        {isProcessing && !scanResult && (
          <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm z-30 flex flex-col items-center justify-center text-white">
            <Loader2 size={40} className="animate-spin text-primary mb-3" />
            <p className="text-xs font-black uppercase tracking-widest">İndirim Doğrulanıyor...</p>
          </div>
        )}

        {error && !scanResult && (
          <div className="absolute bottom-8 left-6 right-6 z-30 bg-rose-600 text-white px-5 py-4 rounded-2xl flex flex-col gap-3 shadow-2xl animate-in slide-in-from-bottom duration-300 max-w-sm mx-auto">
            <div className="flex items-start gap-3 text-xs font-bold leading-relaxed">
              <AlertTriangle size={20} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              onClick={restartScanner}
              className="w-full bg-white text-rose-600 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-rose-50 transition-all active:scale-95"
            >
              <RefreshCw size={14} /> Tekrar Tara
            </button>
          </div>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes scan {
          0%, 100% { transform: translateY(-100px); opacity: 0.25; }
          50% { transform: translateY(100px); opacity: 1; }
        }
        #reader { border: none !important; }
        #reader video { border-radius: 2rem; object-fit: cover; width: 100% !important; height: 100% !important; }
        #reader__dashboard { display: none !important; }
        #reader__status_span { display: none !important; }
      `}} />
    </div>
  );
};

export default QRScanner;
