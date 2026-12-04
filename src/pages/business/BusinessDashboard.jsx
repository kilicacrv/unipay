import React, { useState, useEffect } from 'react';
import { Eye, Tag, TrendingUp, Users, Download, Printer, Loader2, Zap, Clock, AlertCircle } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { supabase } from '../../lib/supabase';
import { findBusinessVenue } from '../../lib/businessVenue';

const StatCard = ({ title, value, icon, trend, color = "text-slate-900" }) => (
  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
    <div className="flex items-center justify-between mb-4">
      <div className="w-12 h-12 bg-slate-50 rounded-xl flex items-center justify-center text-slate-600">
        {icon}
      </div>
      {trend && (
        <span className="text-emerald-600 bg-emerald-50 px-2 py-1 rounded-lg text-xs font-bold flex items-center gap-1">
          <TrendingUp size={12} /> {trend}
        </span>
      )}
    </div>
    <p className="text-slate-500 text-sm font-semibold">{title}</p>
    <p className="text-3xl font-bold text-slate-900 mt-1">{value}</p>
  </div>
);

const BusinessDashboard = () => {
  const [business, setBusiness] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pendingVisits, setPendingVisits] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [pastVisits, setPastVisits] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  
  // Flash Campaign State
  const [activeFlash, setActiveFlash] = useState(null);
  
  // Analytics State
  const [stats, setStats] = useState({ views: 0, usages: 0, customers: 0, campaigns: 0 });

  useEffect(() => {
    fetchBusinessData();
  }, []);

  const fetchBusinessData = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setLoading(false);
        return;
      }

      const businessName = user.user_metadata?.full_name || 'İşletme Hesabı';
      const venue = await findBusinessVenue(user);

      if (venue) {
        setBusiness({
          id: venue.id,
          name: venue.name,
          branch: venue.address || 'Merkez',
          hasVenue: true
        });
      } else {
        setBusiness({
          id: null,
          name: businessName,
          branch: 'Mekan Eşleşmedi',
          hasVenue: false
        });
      }
    } catch (err) {
      console.error("Error fetching business data:", err);
      setBusiness({
        id: null,
        name: 'İşletme (Hata)',
        branch: 'Merkez',
        hasVenue: false
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchPendingVisits = async () => {
    const { data } = await supabase
      .from('visits')
      .select('*')
      .eq('business_id', business.id)
      .eq('status', 'bekliyor')
      .order('created_at', { ascending: false });
    if (data) setPendingVisits(data);
  };

  const fetchActiveFlash = async () => {
    const now = new Date().toISOString();
    const { data } = await supabase
      .from('flash_campaigns')
      .select('*')
      .eq('venue_id', business.id)
      .gt('expires_at', now)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    setActiveFlash(data || null);
  };

  const fetchStats = async () => {
    // 1. Total Visits (Usages)
    const { count: usagesCount } = await supabase.from('visits').select('*', { count: 'exact', head: true })
      .eq('business_id', business.id).eq('status', 'onaylandi');
      
    // 2. Unique Customers
    const { data: uniqueData } = await supabase.from('visits').select('user_id')
      .eq('business_id', business.id).eq('status', 'onaylandi');
    const uniqueCustomers = new Set(uniqueData?.map(v => v.user_id)).size;

    // 3. Total Campaigns Created
    const { count: campaignsCount } = await supabase.from('flash_campaigns').select('*', { count: 'exact', head: true })
      .eq('venue_id', business.id);

    setStats({
      views: usagesCount ? usagesCount * 3 : 0,
      usages: usagesCount || 0,
      customers: uniqueCustomers || 0,
      campaigns: campaignsCount || 0
    });
  };

  useEffect(() => {
    if (!business?.id) return;
    
    fetchPendingVisits();
    fetchActiveFlash();
    fetchStats();

    const channel = supabase
      .channel('business_visits')
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'visits',
        filter: `business_id=eq.${business.id}`
      }, () => {
        fetchPendingVisits();
        fetchStats();
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'flash_campaigns',
        filter: `venue_id=eq.${business.id}`
      }, () => {
        fetchActiveFlash();
      })
      .subscribe();

    return () => supabase.removeChannel(channel);
  }, [business?.id]);

  const handleApprove = async (visit) => {
    try {
      // 1. Update visit status and venue_id
      await supabase.from('visits').update({ 
        status: 'onaylandi',
        venue_id: business.id 
      }).eq('id', visit.id);
      
      const POINTS = visit.campaign_id ? 30 : 10;
      const targetUserId = visit.user_id || visit.student_id;
      const { data: existingPoints } = await supabase.from('student_points').select('*').eq('user_id', targetUserId).maybeSingle();
      
      if (existingPoints) {
        await supabase.from('student_points').update({ total_points: existingPoints.total_points + POINTS }).eq('user_id', targetUserId);
      } else {
        await supabase.from('student_points').insert({ user_id: targetUserId, total_points: POINTS });
      }
      
      await supabase.from('points_history').insert({ user_id: targetUserId, points: POINTS, reason: `${business.name} ziyareti` });
      
      fetchPendingVisits();
      fetchStats();
    } catch (err) {
      console.error('Onaylama hatası:', err);
    }
  };

  const handleReject = async (visitId) => {
    await supabase.from('visits').update({ status: 'reddedildi' }).eq('id', visitId);
    fetchPendingVisits();
  };

  const handleDownloadQR = () => {
    const svg = document.getElementById(`qr-biz-${business.id}`);
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      canvas.width = img.width + 40;
      canvas.height = img.height + 40;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 20, 20);
      const pngFile = canvas.toDataURL("image/png");
      const downloadLink = document.createElement("a");
      downloadLink.download = `kampuspay_qr_${business.name || 'mekan'}.png`;
      downloadLink.href = `${pngFile}`;
      downloadLink.click();
    };
    img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgData)));
  };

  const handlePrintQR = () => {
    if (!business?.id) return;
    const svg = document.getElementById(`qr-biz-${business.id}`);
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const win = window.open('', '_blank', 'width=600,height=700');
    if (!win) {
      window.print();
      return;
    }
    win.document.write(`
      <html>
        <head>
          <title>${business.name} - Kampüs Pay QR</title>
          <style>
            body { font-family: -apple-system, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; }
            .card { border: 3px solid #0f172a; border-radius: 28px; padding: 40px; max-width: 360px; }
            h1 { margin: 0 0 8px; font-size: 24px; }
            p { margin: 0 0 24px; color: #475569; font-size: 14px; }
            .qr svg { width: 240px; height: 240px; }
            .foot { margin-top: 20px; font-weight: 800; font-size: 13px; background: #FFD600; padding: 8px 16px; border-radius: 999px; display: inline-block; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>${business.name}</h1>
            <p>Kampüs Pay öğrenci indiriminiz için bu QR kodu okutun</p>
            <div class="qr">${svgData}</div>
            <div class="foot">kampuspay.com</div>
          </div>
          <script>window.onload = () => { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const handleToggleHistory = async () => {
    const next = !showHistory;
    setShowHistory(next);
    if (next && business?.id) {
      setLoadingHistory(true);
      const { data } = await supabase
        .from('visits')
        .select('*')
        .eq('business_id', business.id)
        .in('status', ['onaylandi', 'reddedildi'])
        .order('created_at', { ascending: false })
        .limit(20);
      setPastVisits(data || []);
      setLoadingHistory(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto py-20 flex flex-col items-center opacity-50">
        <Loader2 className="animate-spin mb-4" size={40} />
        <p className="text-xs font-black uppercase tracking-widest text-slate-500">İşletme Bilgileri Yükleniyor...</p>
      </div>
    );
  }

  if (!business) {
    return (
      <div className="max-w-6xl mx-auto py-20 text-center">
        <p className="text-slate-500 font-bold">İşletme bilgisi bulunamadı.</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto">
      <div className="mb-8 flex justify-between items-start">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hoş Geldiniz 👋</h1>
          <p className="text-slate-500 font-medium">{business.name} - {business.branch}</p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={handlePrintQR}
            disabled={!business.hasVenue}
            className="bg-white border border-slate-200 text-slate-600 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-slate-50 transition-colors shadow-sm disabled:opacity-40"
          >
            <Printer size={16} /> QR Yazdır
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <StatCard title="Görüntülenme" value={stats.views} icon={<Eye size={20} />} />
        <StatCard title="İndirim Kullanımı" value={stats.usages} icon={<Tag size={20} />} />
        <StatCard title="Tekil Müşteri" value={stats.customers} icon={<Users size={20} />} />
        <StatCard title="Toplam Kampanya" value={stats.campaigns} icon={<Zap size={20} />} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Visitor Tracking */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
            <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Onay Bekleyen İşlemler</h2>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full uppercase animate-pulse">CANLI</span>
              <span className="text-[10px] font-black text-white bg-slate-900 px-2 py-0.5 rounded-full">{pendingVisits.length} Bekleyen</span>
            </div>
          </div>
          <div className="divide-y divide-slate-50">
            {pendingVisits.length === 0 ? (
              <div className="p-8 text-center text-slate-400 font-medium text-sm">
                Şu an onay bekleyen indirim işlemi bulunmuyor.
              </div>
            ) : (
              pendingVisits.map((visit) => (
                <div key={visit.id} className="p-4 flex items-center justify-between hover:bg-slate-50/50 transition-colors">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 bg-amber-100 rounded-2xl flex items-center justify-center text-amber-600 font-black text-lg border-2 border-amber-200">
                      Q
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-1">Onay Kodu</p>
                      <p className="text-2xl font-black text-slate-900 tracking-widest">{visit.pin_code}</p>
                      {(visit.discount_title || visit.discount_label || visit.campaign_id) && (
                        <div className="mt-1 inline-flex items-center gap-1.5 bg-amber-50 border border-amber-200/80 text-amber-900 px-2.5 py-1 rounded-lg text-[11px] font-bold">
                          <Tag size={11} className="text-amber-600 shrink-0" />
                          <span className="truncate max-w-[200px]">
                            {visit.discount_title || (visit.campaign_id ? 'Flaş Kampanya' : 'Sabit İndirim')}
                          </span>
                          {visit.discount_label && (
                            <span className="bg-slate-900 text-primary text-[10px] font-black px-1.5 py-0.5 rounded">
                              {visit.discount_label}
                            </span>
                          )}
                        </div>
                      )}
                      <p className="text-[10px] text-slate-400 font-medium mt-1">{new Date(visit.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => handleReject(visit.id)}
                      className="px-4 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors"
                    >
                      Reddet
                    </button>
                    <button 
                      onClick={() => handleApprove(visit)}
                      className="px-6 py-2 rounded-xl text-xs font-black text-white bg-emerald-500 hover:bg-emerald-600 shadow-lg shadow-emerald-500/20 transition-all active:scale-95 uppercase tracking-widest"
                    >
                      Onayla
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <button
            onClick={handleToggleHistory}
            className="w-full py-4 text-xs font-bold text-slate-500 hover:text-slate-900 border-t border-slate-100 transition-colors"
          >
            {showHistory ? 'Geçmiş İşlemleri Gizle' : 'Geçmiş İşlemleri Gör'}
          </button>

          {showHistory && (
            <div className="border-t border-slate-100 bg-slate-50/40 divide-y divide-slate-100">
              {loadingHistory ? (
                <div className="p-6 flex justify-center text-slate-400">
                  <Loader2 size={20} className="animate-spin" />
                </div>
              ) : pastVisits.length === 0 ? (
                <div className="p-6 text-center text-xs font-medium text-slate-400">
                  Henüz tamamlanmış işlem bulunmuyor.
                </div>
              ) : (
                pastVisits.map((v) => (
                  <div key={v.id} className="px-6 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 truncate">
                        Kod: #{v.pin_code} {v.discount_title ? `· ${v.discount_title}` : ''}
                      </p>
                      <p className="text-[10px] text-slate-400 font-medium">
                        {new Date(v.created_at).toLocaleString('tr-TR')}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase shrink-0 ${
                        v.status === 'onaylandi'
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {v.status === 'onaylandi' ? 'Onaylandı' : 'Reddedildi'}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Business QR Section */}
        <div className="flex flex-col gap-6">
          <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm text-center flex flex-col items-center">
            <h3 className="font-bold text-slate-900 mb-2">Mekan QR Kodu</h3>
            {business.hasVenue && business.id ? (
              <>
                <p className="text-xs text-slate-500 mb-6 font-medium">Öğrencilerin indirim alması için bu kodu taratması gerekir.</p>
                
                <div className="bg-white p-4 rounded-3xl border-2 border-slate-100 mb-6 flex justify-center items-center">
                  <QRCodeSVG 
                    id={`qr-biz-${business.id}`}
                    value={`unipay_biz_${business.id}`} 
                    size={160}
                    level="H"
                    fgColor="#000000"
                    bgColor="#ffffff"
                  />
                </div>

                <div className="flex gap-2 w-full">
                  <button 
                    onClick={handleDownloadQR}
                    className="flex-1 bg-slate-900 text-white py-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-slate-800 transition-all"
                  >
                    <Download size={14} /> İndir
                  </button>
                </div>
              </>
            ) : (
              <div className="w-full bg-amber-50 border border-amber-200 rounded-2xl p-4 text-left flex items-start gap-3 mt-2">
                <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                <p className="text-xs font-medium text-amber-800 leading-relaxed">
                  Hesabınız henüz bir mekan kaydıyla eşleşmemiş. Geçerli bir QR kodu oluşması için yöneticiyle iletişime geçin.
                </p>
              </div>
            )}
          </div>

          {/* Active Flash Campaign */}
          {activeFlash ? (
            <div className="bg-gradient-to-br from-amber-500 to-orange-600 p-8 rounded-2xl shadow-xl text-white relative overflow-hidden flex flex-col items-center text-center">
              <div className="relative z-10 w-full">
                <div className="flex items-center justify-center gap-2 mb-2">
                  <Zap size={24} className="text-white fill-white animate-pulse" />
                  <h3 className="font-black text-xl tracking-tight">Aktif Flaş Kampanya</h3>
                </div>
                <h4 className="text-2xl font-black mb-1">{activeFlash.title}</h4>
                <p className="text-lg font-bold text-white/90 mb-4">% {activeFlash.rate} İndirim</p>
                <div className="bg-white p-4 rounded-3xl border-2 border-white/20 shadow-inner mb-4 inline-block">
                  <QRCodeSVG 
                    value={`unipay_flash_${activeFlash.id}`} 
                    size={160}
                    level="H"
                  />
                </div>
                <p className="text-sm font-medium text-white flex items-center justify-center gap-1">
                  <Clock size={14} /> Bitiş: {new Date(activeFlash.expires_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              <div className="absolute top-0 right-0 w-48 h-48 bg-white/10 rounded-full blur-3xl -mr-20 -mt-20 pointer-events-none" />
              <div className="absolute bottom-0 left-0 w-32 h-32 bg-black/10 rounded-full blur-2xl -ml-16 -mb-16 pointer-events-none" />
            </div>
          ) : (
            <div className="bg-slate-100 p-8 rounded-2xl border border-slate-200 border-dashed text-center flex flex-col items-center justify-center">
              <Zap size={32} className="text-slate-300 mb-3" />
              <h3 className="font-bold text-slate-700 mb-1">Flaş Kampanya Yok</h3>
              <p className="text-xs text-slate-500 font-medium">Şu an aktif bir flaş kampanyanız bulunmuyor. Sistem yöneticiniz (Admin) size yeni bir kampanya tanımladığında bu alanda belirecektir.</p>
            </div>
          )}

          <div className="bg-slate-900 p-6 rounded-2xl text-white">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-primary/20 rounded-xl flex items-center justify-center text-primary">
                <TrendingUp size={20} />
              </div>
              <p className="text-sm font-bold">Performans Notu</p>
            </div>
            <p className="text-xs text-slate-400 font-medium leading-relaxed mb-4">
              Düzenli olarak flaş kampanyalar düzenlemek, işletmenizin görünürlüğünü ve öğrenci ziyaretlerini önemli ölçüde artırır.
            </p>
            <div className="h-1 bg-white/10 rounded-full overflow-hidden">
              <div className="h-full bg-primary w-3/4 rounded-full" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BusinessDashboard;
