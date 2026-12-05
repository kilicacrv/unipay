import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Award,
  Banknote,
  Copy,
  Check,
  QrCode,
  Plus,
  Store,
  Users,
  CheckCircle,
  Clock,
  XCircle,
  PhoneCall,
  Wallet,
  X,
  Loader2,
  Share2,
  AlertCircle,
  Sparkles,
  ExternalLink,
  CreditCard,
  ShieldCheck
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import StudentBottomNav from '../../components/StudentBottomNav';

const CATEGORIES = [
  'Cafe', 'Restoran', 'Tatlı', 'Giyim', 'Eğlence', 'Kırtasiye', 'Kişisel Bakım', 'Teknoloji', 'Spor', 'Market', 'Eğitim'
];

const STATUS_META = {
  bekliyor: {
    label: 'İnceleniyor',
    cls: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: Clock
  },
  gorusuluyor: {
    label: 'Görüşülüyor',
    cls: 'bg-blue-50 text-blue-700 border-blue-200',
    icon: PhoneCall
  },
  anlasildi: {
    label: 'Anlaşıldı · Yayında',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle
  },
  reddedildi: {
    label: 'Reddedildi',
    cls: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: XCircle
  }
};

const formatTL = (num) =>
  `${Number(num || 0).toLocaleString('tr-TR')} ₺`;

const CampusAmbassador = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [setupMissing, setSetupMissing] = useState(false);
  const [isVerified, setIsVerified] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [referrals, setReferrals] = useState([]);

  const [copiedKey, setCopiedKey] = useState('');
  const [showQrModal, setShowQrModal] = useState(false);

  // Add Business Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [addError, setAddError] = useState('');
  const [bizForm, setBizForm] = useState({
    business_name: '',
    category: 'Cafe',
    contact_name: '',
    phone: '',
    instagram: '',
    address: '',
    proposed_discount: '',
    notes: ''
  });

  // IBAN Modal
  const [showIbanModal, setShowIbanModal] = useState(false);
  const [ibanInput, setIbanInput] = useState('');
  const [ibanHolder, setIbanHolder] = useState('');
  const [savingIban, setSavingIban] = useState(false);
  const [ibanFeedback, setIbanFeedback] = useState(null);

  const copyText = (val, key) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { user }
      } = await supabase.auth.getUser();
      if (!user) {
        navigate('/login');
        return;
      }
      setCurrentUser(user);

      // Doğrulama kontrolü
      const { data: appData } = await supabase
        .from('applications')
        .select('status')
        .or(`auth_id.eq.${user.id},email.eq.${user.email}`)
        .limit(1)
        .maybeSingle();

      const verified =
        appData?.status === 'onaylandi' ||
        user.email === 'alperenklc55@gmail.com';
      setIsVerified(verified);

      // Profil kaydını garanti et & çek
      await supabase.from('profiles').upsert(
        {
          id: user.id,
          full_name:
            user.user_metadata?.full_name ||
            user.email?.split('@')[0] ||
            'Öğrenci',
          university: user.user_metadata?.university || 'Selçuk Üniversitesi',
          is_verified: verified
        },
        { onConflict: 'id' }
      );

      const { data: prof } = await supabase
        .from('profiles')
        .select('id, full_name, campus_code, iban, iban_holder_name, is_ambassador')
        .eq('id', user.id)
        .maybeSingle();

      if (prof) {
        setProfile(prof);
        setIbanInput(prof.iban || '');
        setIbanHolder(prof.iban_holder_name || prof.full_name || '');
      }

      const { data: refs, error: refErr } = await supabase
        .from('ambassador_referrals')
        .select('*')
        .eq('ambassador_id', user.id)
        .order('created_at', { ascending: false });

      if (refErr) {
        if (
          refErr.code === '42P01' ||
          refErr.message?.includes('ambassador_referrals')
        ) {
          setSetupMissing(true);
        }
      } else {
        setReferrals(refs || []);
      }
    } catch (err) {
      console.error('Elçi verisi alınamadı:', err);
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleAddBusiness = async (e) => {
    e.preventDefault();
    if (!currentUser || !profile?.campus_code) return;
    setAddError('');

    if (!bizForm.business_name.trim() || !bizForm.contact_name.trim() || !bizForm.phone.trim()) {
      setAddError('İşletme adı, yetkili adı ve telefon zorunludur.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.from('ambassador_referrals').insert({
        ambassador_id: currentUser.id,
        ambassador_code: profile.campus_code,
        ambassador_name: profile.full_name || 'Kampüs Elçisi',
        business_name: bizForm.business_name.trim(),
        category: bizForm.category,
        contact_name: bizForm.contact_name.trim(),
        phone: bizForm.phone.trim(),
        instagram: bizForm.instagram.trim().replace(/^@+/, '') || null,
        address: bizForm.address.trim() || null,
        proposed_discount: bizForm.proposed_discount.trim() || null,
        notes: bizForm.notes.trim() || null,
        status: 'bekliyor'
      });

      if (error) throw error;

      // Profili elçi olarak işaretle
      await supabase
        .from('profiles')
        .update({ is_ambassador: true })
        .eq('id', currentUser.id);

      setShowAddModal(false);
      setBizForm({
        business_name: '',
        category: 'Cafe',
        contact_name: '',
        phone: '',
        instagram: '',
        address: '',
        proposed_discount: '',
        notes: ''
      });
      await fetchAll();
    } catch (err) {
      setAddError('Kayıt gönderilemedi: ' + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveIban = async (e) => {
    e.preventDefault();
    if (!currentUser) return;
    setSavingIban(true);
    setIbanFeedback(null);

    const cleanedIban = ibanInput.replace(/\s+/g, '').toUpperCase();
    if (cleanedIban && (!cleanedIban.startsWith('TR') || cleanedIban.length !== 26)) {
      setIbanFeedback({
        type: 'error',
        text: 'Geçerli bir TR IBAN girin (TR ile başlamalı ve 26 karakter olmalıdır).'
      });
      setSavingIban(false);
      return;
    }

    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          iban: cleanedIban || null,
          iban_holder_name: ibanHolder.trim() || profile?.full_name || null,
          is_ambassador: true
        })
        .eq('id', currentUser.id);

      if (error) throw error;

      setProfile((p) => ({
        ...p,
        iban: cleanedIban || null,
        iban_holder_name: ibanHolder.trim() || p?.full_name
      }));
      setIbanFeedback({
        type: 'success',
        text: 'IBAN bilgilerin kaydedildi! Ödemeler bu hesaba yapılacaktır.'
      });
      setTimeout(() => setShowIbanModal(false), 1100);
    } catch (err) {
      setIbanFeedback({ type: 'error', text: err.message });
    } finally {
      setSavingIban(false);
    }
  };

  // Kazanç Hesaplamaları
  const stats = referrals.reduce(
    (acc, r) => {
      if (r.status === 'anlasildi') acc.approvedCount += 1;

      if (r.deal_reward_status === 'hak_edildi') acc.readyToPay += r.deal_reward_amount || 500;
      if (r.deal_reward_status === 'odendi') acc.paidTotal += r.deal_reward_amount || 500;

      if (r.bonus_reward_status === 'hak_edildi') acc.readyToPay += r.bonus_reward_amount || 1000;
      if (r.bonus_reward_status === 'odendi') acc.paidTotal += r.bonus_reward_amount || 1000;

      if (r.status === 'anlasildi' && r.bonus_reward_status === 'kilitli') {
        acc.inProgressBonus += r.bonus_reward_amount || 1000;
      }
      return acc;
    },
    { approvedCount: 0, readyToPay: 0, paidTotal: 0, inProgressBonus: 0 }
  );

  const ambassadorCode = profile?.campus_code || '';
  const inviteLink = ambassadorCode
    ? `${window.location.origin}/isletme-basvurusu?ref=${ambassadorCode}`
    : '';

  const shareToWhatsApp = () => {
    const msg = `Merhaba! Kampüs Pay ile üniversite öğrencilerine özel indirim sunarak işletmenize tamamen ücretsiz yeni öğrenci müşteriler çekebilirsiniz. Benim Kampüs Elçisi linkimden 30 saniyede başvurabilirsiniz:\n${inviteLink}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const shareVenueToFriends = (ref) => {
    const url = `${window.location.origin}/mekan/${ref.venue_id}`;
    const msg = `${ref.business_name} artık Kampüs Pay'de! 🎓🔥 QR okutup öğrenci indirimini kapabilirsin:\n${url}`;
    if (navigator.share) {
      navigator.share({ title: ref.business_name, text: msg, url }).catch(() => {});
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-28 font-sans">
      {/* Header */}
      <header className="bg-slate-900 text-white sticky top-0 z-30 shadow-lg rounded-b-[1.75rem]">
        <div className="max-w-md mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <ArrowLeft size={19} />
            </button>
            <div>
              <h1 className="text-base font-black tracking-tight leading-none flex items-center gap-1.5">
                <Award size={17} className="text-primary" /> Kampüs Elçisi
              </h1>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
                İşletme Getir · 1.500 ₺ Kazan
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setIbanFeedback(null);
              setShowIbanModal(true);
            }}
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-black flex items-center gap-1.5 transition-colors"
          >
            <CreditCard size={14} className="text-primary" />
            {profile?.iban ? 'IBAN Kayıtlı' : 'IBAN Ekle'}
          </button>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 pt-5 space-y-5">
        {loading ? (
          <div className="py-24 flex flex-col items-center text-slate-300">
            <Loader2 size={36} className="animate-spin mb-3" />
            <p className="text-xs font-black uppercase tracking-widest">Yükleniyor</p>
          </div>
        ) : !isVerified ? (
          <div className="bg-white rounded-[2rem] border border-slate-200 p-8 text-center shadow-sm">
            <div className="w-16 h-16 bg-amber-50 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <ShieldCheck size={32} />
            </div>
            <h2 className="text-lg font-black text-slate-900 mb-2">
              Önce Öğrenciliğini Doğrula
            </h2>
            <p className="text-xs text-slate-500 font-medium leading-relaxed mb-6">
              Kampüs Elçisi olup nakit ödül kazanabilmek için doğrulanmış öğrenci hesabın olmalıdır.
            </p>
            <button
              onClick={() => navigate('/dogrulama')}
              className="w-full bg-slate-900 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest"
            >
              Hesabımı Doğrula
            </button>
          </div>
        ) : setupMissing ? (
          <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 flex items-start gap-3">
            <AlertCircle size={22} className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-black text-amber-900 text-sm mb-1">
                Kampüs Elçisi Kurulumu Bekleniyor
              </h3>
              <p className="text-xs text-amber-800 font-medium leading-relaxed">
                Veritabanı kurulumu için <code className="bg-amber-100 px-1 rounded font-bold">setup_ambassadors.sql</code> dosyasını Supabase SQL Editor'de çalıştırın.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* ── HERO REWARD WALLET CARD ── */}
            <div className="bg-slate-900 text-white rounded-[2rem] p-6 shadow-xl relative overflow-hidden border border-slate-800">
              <div className="relative z-10 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                      Toplam Kazancın
                    </p>
                    <p className="text-4xl font-black text-primary tracking-tight leading-none">
                      {formatTL(stats.readyToPay + stats.paidTotal)}
                    </p>
                  </div>
                  <div className="bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 px-3 py-1.5 rounded-2xl text-right">
                    <p className="text-[9px] font-black uppercase tracking-wider">Anlaşılan</p>
                    <p className="text-lg font-black leading-none mt-0.5">{stats.approvedCount} Mekan</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-white/5 border border-white/10 rounded-2xl p-3">
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">
                      Ödenmeye Hazır
                    </p>
                    <p className="text-lg font-black text-emerald-400 mt-0.5">
                      {formatTL(stats.readyToPay)}
                    </p>
                  </div>
                  <div className="bg-white/5 border border-white/10 rounded-2xl p-3">
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">
                      Hesabına Ödenen
                    </p>
                    <p className="text-lg font-black text-white mt-0.5">
                      {formatTL(stats.paidTotal)}
                    </p>
                  </div>
                </div>

                {/* 500 + 1000 = 1500 Breakdown */}
                <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5 space-y-2">
                  <p className="text-[10px] font-black text-primary uppercase tracking-widest flex items-center gap-1.5">
                    <Sparkles size={12} /> Nasıl 1.500 ₺ Kazanırsın?
                  </p>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-semibold">1. Anlaştığın işletme onaylanınca</span>
                    <span className="font-black text-white bg-white/10 px-2 py-0.5 rounded-lg">500 ₺</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-semibold">2. 20 farklı öğrenci QR kullanınca</span>
                    <span className="font-black text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-lg">+1.000 ₺</span>
                  </div>
                </div>
              </div>
              <div className="absolute -right-12 -top-12 w-44 h-44 bg-primary/15 rounded-full blur-3xl pointer-events-none" />
            </div>

            {/* IBAN Reminder Banner if earnings exist without IBAN */}
            {stats.readyToPay > 0 && !profile?.iban && (
              <button
                type="button"
                onClick={() => setShowIbanModal(true)}
                className="w-full bg-amber-50 border border-amber-300 rounded-2xl p-3.5 flex items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-2.5">
                  <Wallet size={20} className="text-amber-600 shrink-0" />
                  <div>
                    <p className="text-xs font-black text-amber-900">
                      {formatTL(stats.readyToPay)} ödemen hazır!
                    </p>
                    <p className="text-[11px] text-amber-700 font-medium">
                      Ödemeni alabilmek için IBAN bilgini ekle.
                    </p>
                  </div>
                </div>
                <span className="bg-slate-900 text-primary text-[10px] font-black px-2.5 py-1.5 rounded-xl shrink-0">
                  IBAN Ekle
                </span>
              </button>
            )}

            {/* ── PERSONAL INVITE LINK & ACTIONS ── */}
            <div className="bg-white rounded-[2rem] border border-slate-200 p-5 shadow-sm space-y-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Özel Elçi Kodun & Davet Linkin
                  </p>
                  <p className="text-lg font-black font-mono text-slate-900 tracking-wider mt-0.5">
                    {ambassadorCode || 'KP-...'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="w-11 h-11 rounded-2xl bg-slate-900 text-primary flex items-center justify-center shadow-sm hover:brightness-110 active:scale-95 transition-all"
                  title="İşletmeye QR Okut"
                >
                  <QrCode size={20} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => copyText(inviteLink, 'link')}
                  className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black flex items-center justify-center gap-1.5 transition-colors"
                >
                  {copiedKey === 'link' ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {copiedKey === 'link' ? 'Kopyalandı!' : 'Linki Kopyala'}
                </button>
                <button
                  type="button"
                  onClick={shareToWhatsApp}
                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                >
                  <Share2 size={14} /> WhatsApp'tan At
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setAddError('');
                  setShowAddModal(true);
                }}
                className="w-full py-3.5 px-4 rounded-2xl bg-primary text-slate-950 font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 shadow-md shadow-primary/25 hover:brightness-95 active:scale-[0.99] transition-all"
              >
                <Plus size={17} strokeWidth={2.5} /> Görüştüğüm İşletmeyi Ekle
              </button>
            </div>

            {/* ── REFERRED BUSINESSES LIST ── */}
            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-black text-slate-500 uppercase tracking-widest">
                  Getirdiğim İşletmeler ({referrals.length})
                </h2>
              </div>

              {referrals.length === 0 ? (
                <div className="bg-white rounded-[2rem] border border-dashed border-slate-200 p-8 text-center">
                  <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto mb-3 text-slate-400">
                    <Store size={26} />
                  </div>
                  <p className="text-sm font-black text-slate-800 mb-1">
                    Henüz işletme eklemedin
                  </p>
                  <p className="text-xs text-slate-500 font-medium leading-relaxed mb-4">
                    Favori kafene, restoranına veya berberine Kampüs Pay'den bahset; ya linkini gönder ya da yukarıdan bilgilerini ekle — anlaşınca <strong>500 ₺</strong>, 20 farklı öğrenci QR kullanınca <strong>+1.000 ₺</strong> kazan!
                  </p>
                </div>
              ) : (
                referrals.map((ref) => {
                  const st = STATUS_META[ref.status] || STATUS_META.bekliyor;
                  const StIcon = st.icon;
                  const target = ref.unique_qr_target || 20;
                  const count = Math.min(ref.unique_qr_count || 0, target);
                  const pct = Math.min(100, Math.round(((ref.unique_qr_count || 0) / target) * 100));

                  return (
                    <div
                      key={ref.id}
                      className="bg-white rounded-[1.75rem] border border-slate-200/90 p-5 shadow-sm space-y-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                            <span className="text-[10px] font-black uppercase tracking-wider bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md">
                              {ref.category}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full border ${st.cls}`}
                            >
                              <StIcon size={11} /> {st.label}
                            </span>
                          </div>
                          <h3 className="text-base font-black text-slate-900 leading-tight">
                            {ref.business_name}
                          </h3>
                          {ref.proposed_discount && (
                            <p className="text-[11px] font-bold text-slate-500 mt-0.5">
                              Teklif: {ref.proposed_discount}
                            </p>
                          )}
                        </div>

                        {ref.venue_id && (
                          <button
                            type="button"
                            onClick={() => navigate(`/mekan/${ref.venue_id}`)}
                            className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-900 hover:text-white text-slate-600 flex items-center justify-center shrink-0 transition-colors"
                            title="Mekan Sayfasını Gör"
                          >
                            <ExternalLink size={15} />
                          </button>
                        )}
                      </div>

                      {/* Stage 1 & Stage 2 Reward Progress */}
                      {ref.status !== 'reddedildi' && (
                        <div className="space-y-2.5 pt-2 border-t border-slate-100">
                          {/* Stage 1: 500 TL */}
                          <div className="flex items-center justify-between gap-2 bg-slate-50 rounded-xl p-3">
                            <div className="flex items-center gap-2">
                              <Banknote size={15} className="text-emerald-600 shrink-0" />
                              <span className="text-xs font-bold text-slate-700">
                                1. Anlaşma Ödülü
                              </span>
                            </div>
                            <span
                              className={`text-[11px] font-black px-2.5 py-1 rounded-lg ${
                                ref.deal_reward_status === 'odendi'
                                  ? 'bg-emerald-600 text-white'
                                  : ref.deal_reward_status === 'hak_edildi'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-slate-200/70 text-slate-500'
                              }`}
                            >
                              {ref.deal_reward_status === 'odendi'
                                ? '500 ₺ Ödendi ✓'
                                : ref.deal_reward_status === 'hak_edildi'
                                ? '500 ₺ Hak Edildi'
                                : '500 ₺ · Onay Bekliyor'}
                            </span>
                          </div>

                          {/* Stage 2: 20 Unique QR -> +1000 TL */}
                          <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <Users size={14} className="text-amber-600 shrink-0" />
                                <span className="text-xs font-bold text-slate-700">
                                  2. Aktiflik Bonusu ({count}/{target} Farklı Öğrenci)
                                </span>
                              </div>
                              <span
                                className={`text-[11px] font-black px-2 py-0.5 rounded-lg shrink-0 ${
                                  ref.bonus_reward_status === 'odendi'
                                    ? 'bg-emerald-600 text-white'
                                    : ref.bonus_reward_status === 'hak_edildi'
                                    ? 'bg-primary text-slate-950'
                                    : 'bg-slate-200/70 text-slate-500'
                                }`}
                              >
                                {ref.bonus_reward_status === 'odendi'
                                  ? '1.000 ₺ Ödendi ✓'
                                  : ref.bonus_reward_status === 'hak_edildi'
                                  ? '+1.000 ₺ Hak Edildi!'
                                  : '+1.000 ₺'}
                              </span>
                            </div>

                            <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-700 ${
                                  pct >= 100 ? 'bg-emerald-500' : 'bg-primary'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>

                            {ref.status === 'anlasildi' && ref.venue_id && count < target && (
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <p className="text-[10px] text-slate-500 font-semibold">
                                  <strong>{target - count}</strong> farklı öğrenci daha QR okutunca +1.000 ₺ açılır!
                                </p>
                                <button
                                  type="button"
                                  onClick={() => shareVenueToFriends(ref)}
                                  className="text-[10px] font-black text-slate-900 bg-primary px-2.5 py-1 rounded-lg shrink-0"
                                >
                                  Paylaş
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {ref.admin_note && (
                        <p className="text-[11px] bg-amber-50/70 border border-amber-200/60 text-amber-900 rounded-xl p-2.5 font-medium">
                          <strong>Not:</strong> {ref.admin_note}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </main>

      {/* ════════════════ ADD BUSINESS MODAL ════════════════ */}
      {showAddModal && (
        <div className="fixed inset-0 z-[80] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setShowAddModal(false)}
          />
          <form
            onSubmit={handleAddBusiness}
            className="relative bg-white rounded-t-[2rem] max-h-[90vh] flex flex-col max-w-md w-full mx-auto shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-300"
          >
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-base font-black text-slate-900">
                  Görüştüğüm İşletmeyi Ekle
                </h2>
                <p className="text-[11px] text-slate-500 font-medium">
                  Anlaşma onaylanınca 500 ₺, 20 tekil QR'da +1.000 ₺ kazan!
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
              {addError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                  {addError}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  İşletme Adı *
                </label>
                <input
                  required
                  type="text"
                  value={bizForm.business_name}
                  onChange={(e) => setBizForm({ ...bizForm, business_name: e.target.value })}
                  placeholder="Örn: Mandala Cafe"
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                    Kategori
                  </label>
                  <select
                    value={bizForm.category}
                    onChange={(e) => setBizForm({ ...bizForm, category: e.target.value })}
                    className="w-full px-3 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                    Yetkili Adı *
                  </label>
                  <input
                    required
                    type="text"
                    value={bizForm.contact_name}
                    onChange={(e) => setBizForm({ ...bizForm, contact_name: e.target.value })}
                    placeholder="Örn: Ahmet Bey"
                    className="w-full px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                    Yetkili Telefon *
                  </label>
                  <input
                    required
                    type="tel"
                    value={bizForm.phone}
                    onChange={(e) => setBizForm({ ...bizForm, phone: e.target.value })}
                    placeholder="05XX XXX XX XX"
                    className="w-full px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                    Instagram
                  </label>
                  <input
                    type="text"
                    value={bizForm.instagram}
                    onChange={(e) => setBizForm({ ...bizForm, instagram: e.target.value })}
                    placeholder="@mekanadi"
                    className="w-full px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  Konuşulan İndirim Teklifi (Opsiyonel)
                </label>
                <input
                  type="text"
                  value={bizForm.proposed_discount}
                  onChange={(e) => setBizForm({ ...bizForm, proposed_discount: e.target.value })}
                  placeholder="Örn: Kahvelerde %20 veya Ice Latte 99₺"
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  Adres / Mahalle
                </label>
                <input
                  type="text"
                  value={bizForm.address}
                  onChange={(e) => setBizForm({ ...bizForm, address: e.target.value })}
                  placeholder="Örn: Bosna Hersek Mah., Yeni İstanbul Cd."
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  Kısa Not (Opsiyonel)
                </label>
                <textarea
                  rows={2}
                  value={bizForm.notes}
                  onChange={(e) => setBizForm({ ...bizForm, notes: e.target.value })}
                  placeholder="İşletme sahibiyle görüştüm, yarın aranmayı bekliyor..."
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 outline-none focus:border-slate-900 resize-none"
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 bg-white">
              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-slate-900 text-primary py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                {submitting ? 'Gönderiliyor...' : 'İşletmeyi Kaydet ve Gönder'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ════════════════ IBAN SETTINGS MODAL ════════════════ */}
      {showIbanModal && (
        <div className="fixed inset-0 z-[80] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setShowIbanModal(false)}
          />
          <form
            onSubmit={handleSaveIban}
            className="relative bg-white rounded-t-[2rem] max-w-md w-full mx-auto shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-300"
          >
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <CreditCard size={18} className="text-emerald-600" /> Ödeme IBAN Bilgilerim
              </h2>
              <button
                type="button"
                onClick={() => setShowIbanModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                500 ₺ anlaşma ödüllerin ve +1.000 ₺ aktiflik bonusların aşağıdaki TR IBAN hesabına gönderilir.
              </p>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  Hesap Sahibi Ad Soyad
                </label>
                <input
                  type="text"
                  required
                  value={ibanHolder}
                  onChange={(e) => setIbanHolder(e.target.value)}
                  placeholder="Ad Soyad"
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  IBAN (TR ile başlayan 26 hane)
                </label>
                <input
                  type="text"
                  required
                  value={ibanInput}
                  onChange={(e) => setIbanInput(e.target.value.toUpperCase())}
                  placeholder="TR00 0000 0000 0000 0000 0000 00"
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-black font-mono text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              {ibanFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold border ${
                    ibanFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {ibanFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={savingIban}
                className="w-full bg-slate-900 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {savingIban ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                IBAN Bilgilerini Kaydet
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ════════════════ QR MODAL (FOR IN-STORE PITCH) ════════════════ */}
      {showQrModal && inviteLink && (
        <div
          onClick={() => setShowQrModal(false)}
          className="fixed inset-0 z-[90] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[2rem] p-6 max-w-xs w-full text-center shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                İşletme Başvuru QR'ı
              </span>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-slate-500 font-medium leading-relaxed">
              İşletme sahibine bu QR kodu okut — başvuru formu senin elçi kodunla (<strong>{ambassadorCode}</strong>) otomatik açılır!
            </p>
            <div className="p-4 bg-slate-50 rounded-3xl border border-slate-200 inline-block">
              <QRCodeSVG value={inviteLink} size={200} level="M" />
            </div>
            <p className="text-lg font-black font-mono text-slate-900">{ambassadorCode}</p>
          </div>
        </div>
      )}

      <StudentBottomNav />
    </div>
  );
};

export default CampusAmbassador;
