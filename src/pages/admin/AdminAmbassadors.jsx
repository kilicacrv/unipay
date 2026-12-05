import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Award,
  Banknote,
  CheckCircle,
  Clock,
  XCircle,
  PhoneCall,
  RefreshCw,
  Copy,
  Check,
  Store,
  Users,
  ExternalLink,
  Trash2,
  AlertCircle,
  CreditCard,
  Loader2,
  X,
  Link as LinkIcon
} from 'lucide-react';
import { supabase } from '../../lib/supabase';

const formatTL = (num) => `${Number(num || 0).toLocaleString('tr-TR')} ₺`;

const STATUS_BADGES = {
  bekliyor: { label: 'Bekliyor', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  gorusuluyor: { label: 'Görüşülüyor', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  anlasildi: { label: 'Anlaşıldı', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  reddedildi: { label: 'Reddedildi', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
};

const AdminAmbassadors = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [setupMissing, setSetupMissing] = useState(false);
  const [referrals, setReferrals] = useState([]);
  const [profilesMap, setProfilesMap] = useState({});
  const [venues, setVenues] = useState([]);
  const [filter, setFilter] = useState('all'); // all | bekliyor | gorusuluyor | anlasildi | payout_due
  const [refreshingQr, setRefreshingQr] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  // Approve & Link Venue Modal
  const [approvingRef, setApprovingRef] = useState(null);
  const [linkMode, setLinkMode] = useState('create'); // 'create' | 'existing'
  const [selectedVenueId, setSelectedVenueId] = useState('');
  const [approvingBusy, setApprovingBusy] = useState(false);

  const copyIban = (iban, id) => {
    if (!iban) return;
    navigator.clipboard?.writeText(iban).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [refRes, venuesRes] = await Promise.all([
        supabase
          .from('ambassador_referrals')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('venues')
          .select('id, name, category')
          .order('name', { ascending: true })
      ]);

      if (refRes.error) {
        if (
          refRes.error.code === '42P01' ||
          refRes.error.message?.includes('ambassador_referrals')
        ) {
          setSetupMissing(true);
          setLoading(false);
          return;
        }
        throw refRes.error;
      }

      const list = refRes.data || [];
      setReferrals(list);
      setVenues(venuesRes.data || []);

      // Elçi profillerini (IBAN dahil) çek
      const ambIds = Array.from(new Set(list.map((r) => r.ambassador_id).filter(Boolean)));
      if (ambIds.length > 0) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, campus_code, iban, iban_holder_name, university')
          .in('id', ambIds);
        const map = {};
        (profs || []).forEach((p) => {
          map[p.id] = p;
        });
        setProfilesMap(map);
      }
    } catch (err) {
      console.error('Elçi verileri alınamadı:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleRecalculateQr = async () => {
    setRefreshingQr(true);
    try {
      const { error } = await supabase.rpc('recalculate_all_ambassador_qr');
      if (error) throw error;
      await fetchAll();
    } catch (err) {
      alert('QR sayaçları güncellenemedi: ' + err.message);
    } finally {
      setRefreshingQr(false);
    }
  };

  const handleSetStatus = async (ref, newStatus) => {
    let adminNote = ref.admin_note || null;
    if (newStatus === 'reddedildi') {
      const input = window.prompt('Reddetme nedeni (öğrenciye görünecek, opsiyonel):', '');
      if (input === null) return;
      adminNote = input.trim() || null;
    }

    const { error } = await supabase
      .from('ambassador_referrals')
      .update({ status: newStatus, admin_note: adminNote })
      .eq('id', ref.id);

    if (error) {
      alert('Durum güncellenemedi: ' + error.message);
      return;
    }
    await fetchAll();
  };

  const openApproveModal = (ref) => {
    setApprovingRef(ref);
    // Aynı isimde mevcut mekan varsa otomatik seçili gelsin
    const match = venues.find(
      (v) => v.name?.toLowerCase().trim() === ref.business_name?.toLowerCase().trim()
    );
    if (match) {
      setLinkMode('existing');
      setSelectedVenueId(String(match.id));
    } else {
      setLinkMode('create');
      setSelectedVenueId(venues[0] ? String(venues[0].id) : '');
    }
  };

  const handleConfirmApprove = async (e) => {
    e.preventDefault();
    if (!approvingRef) return;
    setApprovingBusy(true);

    try {
      let linkedVenueId = null;

      if (linkMode === 'create') {
        const { data: createdVenue, error: vErr } = await supabase
          .from('venues')
          .insert({
            name: approvingRef.business_name,
            category: approvingRef.category || 'Cafe',
            phone: approvingRef.phone || '',
            instagram: approvingRef.instagram || '',
            address: approvingRef.address || 'Bosna Hersek Mah., Konya',
            lat: 38.0232,
            lng: 32.5103,
            rating: 5.0,
            image_url:
              'https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&q=80&w=800',
            ambassador_user_id: approvingRef.ambassador_id,
            ambassador_code: approvingRef.ambassador_code
          })
          .select('id')
          .single();

        if (vErr) throw vErr;
        linkedVenueId = String(createdVenue.id);
      } else {
        if (!selectedVenueId) throw new Error('Lütfen bağlanacak mekanı seçin.');
        linkedVenueId = selectedVenueId;
        await supabase
          .from('venues')
          .update({
            ambassador_user_id: approvingRef.ambassador_id,
            ambassador_code: approvingRef.ambassador_code
          })
          .eq('id', linkedVenueId);
      }

      // Referral kaydını onayla ve 500 ₺ anlaşma ödülünü "hak_edildi" yap
      const { error: uErr } = await supabase
        .from('ambassador_referrals')
        .update({
          status: 'anlasildi',
          venue_id: linkedVenueId,
          deal_reward_status:
            approvingRef.deal_reward_status === 'odendi' ? 'odendi' : 'hak_edildi',
          approved_at: new Date().toISOString()
        })
        .eq('id', approvingRef.id);

      if (uErr) throw uErr;

      // Eğer business_applications bağlantısı varsa onu da onaylandı yap
      if (approvingRef.application_id) {
        await supabase
          .from('business_applications')
          .update({ status: 'onaylandi' })
          .eq('id', approvingRef.application_id);
      }

      // Mevcut QR kullanımlarını hemen hesapla
      await supabase.rpc('recalculate_venue_ambassador_qr', {
        p_venue_id: linkedVenueId
      });

      setApprovingRef(null);
      await fetchAll();
      alert('Anlaşma onaylandı! Mekan bağlandı ve elçinin 500 ₺ hak edişi açıldı.');
    } catch (err) {
      alert('Onaylama hatası: ' + err.message);
    } finally {
      setApprovingBusy(false);
    }
  };

  const handleMarkPaid = async (ref, stage) => {
    const label = stage === 'deal' ? '500 ₺ Anlaşma Ödülü' : '1.000 ₺ (20 QR) Aktiflik Bonusu';
    if (!window.confirm(`${ref.ambassador_name} için "${label}" ödendi olarak işaretlensin mi?`)) return;

    const payload =
      stage === 'deal'
        ? { deal_reward_status: 'odendi', deal_reward_paid_at: new Date().toISOString() }
        : { bonus_reward_status: 'odendi', bonus_reward_paid_at: new Date().toISOString() };

    const { error } = await supabase
      .from('ambassador_referrals')
      .update(payload)
      .eq('id', ref.id);

    if (error) {
      alert('Ödeme işaretlenemedi: ' + error.message);
      return;
    }
    await fetchAll();
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Bu elçi kaydını silmek istediğinize emin misiniz?')) return;
    await supabase.from('ambassador_referrals').delete().eq('id', id);
    await fetchAll();
  };

  // KPI Hesaplamaları
  const kpi = referrals.reduce(
    (acc, r) => {
      if (r.status === 'anlasildi') acc.approved += 1;
      if (r.deal_reward_status === 'hak_edildi') acc.dueAmount += r.deal_reward_amount || 500;
      if (r.bonus_reward_status === 'hak_edildi') acc.dueAmount += r.bonus_reward_amount || 1000;
      if (r.deal_reward_status === 'odendi') acc.paidAmount += r.deal_reward_amount || 500;
      if (r.bonus_reward_status === 'odendi') acc.paidAmount += r.bonus_reward_amount || 1000;
      return acc;
    },
    { approved: 0, dueAmount: 0, paidAmount: 0 }
  );

  const filtered = referrals.filter((r) => {
    if (filter === 'payout_due') {
      return r.deal_reward_status === 'hak_edildi' || r.bonus_reward_status === 'hak_edildi';
    }
    if (filter === 'all') return true;
    return r.status === filter;
  });

  if (setupMissing) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-3xl p-8 flex items-start gap-4">
        <AlertCircle size={24} className="text-amber-600 shrink-0 mt-0.5" />
        <div>
          <h3 className="font-black text-amber-900 text-base mb-1">
            Kampüs Elçisi Tabloları Henüz Kurulmamış
          </h3>
          <p className="text-sm text-amber-800 font-medium leading-relaxed">
            Bu paneli kullanmak için proje dizinindeki{' '}
            <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">setup_ambassadors.sql</code>{' '}
            dosyasını Supabase SQL Editor'de çalıştırın.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-slate-500">
            Anlaşma başı <strong className="text-slate-900">500 ₺</strong> + 20 farklı öğrenci QR kullanımında{' '}
            <strong className="text-emerald-700">+1.000 ₺</strong> (Toplam 1.500 ₺)
          </p>
        </div>
        <button
          onClick={handleRecalculateQr}
          disabled={refreshingQr}
          className="inline-flex items-center justify-center gap-2 bg-slate-900 text-white px-5 py-3 rounded-xl text-xs font-black uppercase tracking-wider hover:bg-slate-800 shadow-sm disabled:opacity-50"
        >
          <RefreshCw size={14} className={refreshingQr ? 'animate-spin' : ''} />
          {refreshingQr ? 'Hesaplanıyor...' : 'QR Sayaçlarını Güncelle'}
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Toplam Öneri</p>
          <p className="text-3xl font-black text-slate-900 mt-1">{referrals.length}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Anlaşılan Mekan</p>
          <p className="text-3xl font-black text-emerald-600 mt-1">{kpi.approved}</p>
        </div>
        <div className="bg-amber-50 rounded-2xl border border-amber-200 p-5 shadow-sm">
          <p className="text-[11px] font-black text-amber-700 uppercase tracking-wider">Ödeme Bekleyen</p>
          <p className="text-3xl font-black text-amber-800 mt-1">{formatTL(kpi.dueAmount)}</p>
        </div>
        <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-sm">
          <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Toplam Ödenen</p>
          <p className="text-3xl font-black text-primary mt-1">{formatTL(kpi.paidAmount)}</p>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {[
          { key: 'all', label: `Tümü (${referrals.length})` },
          {
            key: 'payout_due',
            label: `💰 Ödeme Bekleyen (${
              referrals.filter(
                (r) => r.deal_reward_status === 'hak_edildi' || r.bonus_reward_status === 'hak_edildi'
              ).length
            })`
          },
          { key: 'bekliyor', label: `Bekliyor (${referrals.filter((r) => r.status === 'bekliyor').length})` },
          { key: 'gorusuluyor', label: `Görüşülüyor (${referrals.filter((r) => r.status === 'gorusuluyor').length})` },
          { key: 'anlasildi', label: `Anlaşıldı (${referrals.filter((r) => r.status === 'anlasildi').length})` }
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setFilter(t.key)}
            className={`px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap border transition-all ${
              filter === t.key
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Referrals List */}
      {loading ? (
        <div className="py-20 flex flex-col items-center text-slate-300">
          <Loader2 size={36} className="animate-spin mb-3" />
          <p className="text-xs font-black uppercase tracking-widest">Yükleniyor</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-14 text-center text-slate-400">
          <Award size={40} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm font-bold">Bu filtrede elçi işletme kaydı yok.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((ref) => {
            const prof = profilesMap[ref.ambassador_id];
            const badge = STATUS_BADGES[ref.status] || STATUS_BADGES.bekliyor;
            const target = ref.unique_qr_target || 20;
            const count = ref.unique_qr_count || 0;
            const pct = Math.min(100, Math.round((count / target) * 100));

            return (
              <div
                key={ref.id}
                className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4"
              >
                {/* Top Row: Business & Ambassador */}
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="bg-slate-900 text-primary text-[10px] font-black uppercase px-2.5 py-0.5 rounded-lg">
                        {ref.category}
                      </span>
                      <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-[11px] text-slate-400 font-medium">
                        {new Date(ref.created_at).toLocaleDateString('tr-TR')}
                      </span>
                    </div>
                    <h3 className="text-xl font-black text-slate-900">{ref.business_name}</h3>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 font-medium">
                      {ref.contact_name && <span>👤 {ref.contact_name}</span>}
                      {ref.phone && (
                        <a href={`tel:${ref.phone}`} className="text-blue-600 font-bold hover:underline">
                          📱 {ref.phone}
                        </a>
                      )}
                      {ref.instagram && <span>📸 @{ref.instagram}</span>}
                      {ref.proposed_discount && (
                        <span className="text-emerald-700 font-bold">🏷️ {ref.proposed_discount}</span>
                      )}
                    </div>
                    {ref.address && <p className="text-xs text-slate-400">📍 {ref.address}</p>}
                    {ref.notes && (
                      <p className="text-xs bg-slate-50 border border-slate-100 rounded-xl p-2.5 text-slate-600 mt-1">
                        💬 {ref.notes}
                      </p>
                    )}
                  </div>

                  {/* Ambassador & IBAN Box */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 lg:w-80 shrink-0 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
                        <Award size={12} className="text-amber-500" /> Kampüs Elçisi
                      </span>
                      <span className="text-[11px] font-black font-mono bg-slate-900 text-primary px-2 py-0.5 rounded-md">
                        {ref.ambassador_code}
                      </span>
                    </div>
                    <p className="text-sm font-black text-slate-900">
                      {prof?.full_name || ref.ambassador_name}
                    </p>
                    {prof?.iban ? (
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold text-slate-400 truncate">
                            {prof.iban_holder_name || prof.full_name}
                          </p>
                          <p className="text-[11px] font-black font-mono text-slate-800 truncate">
                            {prof.iban}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyIban(prof.iban, ref.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[10px] font-black flex items-center gap-1 shrink-0"
                        >
                          {copiedId === ref.id ? <Check size={11} /> : <Copy size={11} />}
                          {copiedId === ref.id ? 'OK' : 'IBAN'}
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-amber-700 font-bold flex items-center gap-1">
                        <CreditCard size={12} /> Elçi henüz IBAN girmemiş
                      </p>
                    )}
                  </div>
                </div>

                {/* Stage 1 & Stage 2 Payout Controls (When Approved) */}
                {ref.status === 'anlasildi' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                    {/* Stage 1: 500 TL Deal Reward */}
                    <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-4 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                          1. Anlaşma Ödülü
                        </p>
                        <p className="text-lg font-black text-slate-900">
                          {formatTL(ref.deal_reward_amount || 500)}
                        </p>
                        {ref.deal_reward_paid_at && (
                          <p className="text-[10px] text-emerald-600 font-bold">
                            Ödendi: {new Date(ref.deal_reward_paid_at).toLocaleDateString('tr-TR')}
                          </p>
                        )}
                      </div>
                      {ref.deal_reward_status === 'odendi' ? (
                        <span className="bg-emerald-100 text-emerald-700 text-xs font-black px-3 py-2 rounded-xl">
                          ✅ Ödendi
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleMarkPaid(ref, 'deal')}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-4 py-2.5 rounded-xl shadow-sm flex items-center gap-1.5"
                        >
                          <Banknote size={14} /> 500 ₺ Ödendi İşaretle
                        </button>
                      )}
                    </div>

                    {/* Stage 2: 20 Unique QR -> 1000 TL Bonus */}
                    <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                            2. Aktiflik Bonusu ({count} / {target} Farklı Öğrenci QR)
                          </p>
                          <p className="text-lg font-black text-slate-900">
                            {formatTL(ref.bonus_reward_amount || 1000)}
                          </p>
                        </div>

                        {ref.bonus_reward_status === 'odendi' ? (
                          <span className="bg-emerald-100 text-emerald-700 text-xs font-black px-3 py-2 rounded-xl">
                            ✅ Ödendi
                          </span>
                        ) : ref.bonus_reward_status === 'hak_edildi' ? (
                          <button
                            type="button"
                            onClick={() => handleMarkPaid(ref, 'bonus')}
                            className="bg-slate-900 hover:bg-slate-800 text-primary text-xs font-black px-3.5 py-2.5 rounded-xl shadow-sm flex items-center gap-1.5"
                          >
                            <Banknote size={14} /> 1.000 ₺ Öde
                          </button>
                        ) : (
                          <span className="bg-slate-200 text-slate-600 text-[11px] font-black px-3 py-1.5 rounded-xl">
                            🔒 {target - count} kişi kaldı
                          </span>
                        )}
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pct >= 100 ? 'bg-emerald-500' : 'bg-primary'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Bottom Action Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div className="flex flex-wrap gap-2">
                    {ref.status === 'bekliyor' && (
                      <button
                        type="button"
                        onClick={() => handleSetStatus(ref, 'gorusuluyor')}
                        className="px-3.5 py-2 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-black flex items-center gap-1.5"
                      >
                        <PhoneCall size={14} /> Görüşülüyor
                      </button>
                    )}
                    {ref.status !== 'anlasildi' && (
                      <button
                        type="button"
                        onClick={() => openApproveModal(ref)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 text-xs font-black flex items-center gap-1.5 shadow-sm"
                      >
                        <CheckCircle size={14} /> Anlaşmayı Onayla & 500 ₺ Aç
                      </button>
                    )}
                    {ref.status !== 'reddedildi' && ref.status !== 'anlasildi' && (
                      <button
                        type="button"
                        onClick={() => handleSetStatus(ref, 'reddedildi')}
                        className="px-3.5 py-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs font-black flex items-center gap-1.5"
                      >
                        <XCircle size={14} /> Reddet
                      </button>
                    )}
                    {ref.venue_id && (
                      <button
                        type="button"
                        onClick={() => navigate(`/admin/venues/${ref.venue_id}`)}
                        className="px-3.5 py-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800 text-xs font-black flex items-center gap-1.5"
                      >
                        <Store size={14} /> Mekanı Yönet <ExternalLink size={12} />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDelete(ref.id)}
                    className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                    title="Kaydı Sil"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ════════════════ APPROVE & LINK VENUE MODAL ════════════════ */}
      {approvingRef && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmApprove}
            className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                <CheckCircle size={18} className="text-emerald-600" /> Anlaşmayı Onayla
              </h3>
              <button
                type="button"
                onClick={() => setApprovingRef(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 text-xs text-emerald-900 font-semibold leading-relaxed">
                <strong>{approvingRef.business_name}</strong> onaylandığında elçi{' '}
                <strong>{approvingRef.ambassador_name}</strong> için <strong>500 ₺ hak ediş</strong> açılır ve o mekandaki{' '}
                <strong>20 farklı öğrenci QR kullanımı</strong> otomatik sayılmaya başlar.
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setLinkMode('create')}
                  className={`py-2.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                    linkMode === 'create' ? 'bg-slate-900 text-white' : 'text-slate-500'
                  }`}
                >
                  <Store size={13} /> Yeni Mekan Oluştur
                </button>
                <button
                  type="button"
                  onClick={() => setLinkMode('existing')}
                  className={`py-2.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                    linkMode === 'existing' ? 'bg-slate-900 text-white' : 'text-slate-500'
                  }`}
                >
                  <LinkIcon size={13} /> Mevcut Mekana Bağla
                </button>
              </div>

              {linkMode === 'create' ? (
                <p className="text-xs text-slate-500 font-medium leading-relaxed">
                  Sistem otomatik olarak <strong>{approvingRef.business_name}</strong> mekan kaydını oluşturur ve elçi sayacına bağlar. Daha sonra Mekan Yönetimi'nden logo ve indirim ekleyebilirsiniz.
                </p>
              ) : (
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                    Bağlanacak Mekanı Seçin
                  </label>
                  <select
                    required
                    value={selectedVenueId}
                    onChange={(e) => setSelectedVenueId(e.target.value)}
                    className="w-full px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                  >
                    <option value="">Mekan seçin...</option>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.category})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={approvingBusy}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3.5 rounded-xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {approvingBusy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
                {approvingBusy ? 'Onaylanıyor...' : 'Onayla ve 500 ₺ Hak Ediş Aç'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default AdminAmbassadors;
