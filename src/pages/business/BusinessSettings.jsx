import React, { useState, useEffect } from 'react';
import {
  Lock,
  Bell,
  Volume2,
  LogOut,
  ChevronRight,
  Mail,
  Store,
  CheckCircle,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { signOut, supabase } from '../../lib/supabase';
import { findBusinessVenue } from '../../lib/businessVenue';

const SettingRow = ({ icon, title, desc, action, danger }) => (
  <div className="p-5 sm:p-6 flex items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors">
    <div className="flex items-center gap-4 min-w-0">
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${danger ? 'bg-rose-50 text-rose-500' : 'bg-slate-50 text-slate-600'}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <h3 className={`text-sm font-bold ${danger ? 'text-rose-600' : 'text-slate-900'}`}>{title}</h3>
        <p className="text-[11px] text-slate-500 font-medium mt-0.5 truncate">{desc}</p>
      </div>
    </div>
    <div className="shrink-0">
      {action || <ChevronRight size={18} className="text-slate-300" />}
    </div>
  </div>
);

const BusinessSettings = () => {
  const navigate = useNavigate();
  const [userEmail, setUserEmail] = useState('');
  const [venue, setVenue] = useState(null);
  const [emailNotif, setEmailNotif] = useState(true);
  const [soundNotif, setSoundNotif] = useState(true);
  const [savingPref, setSavingPref] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Password Modal
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);

  // Email Modal
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setUserEmail(user.email || '');
    setNewEmail(user.email || '');
    if (typeof user.user_metadata?.email_notifications === 'boolean') {
      setEmailNotif(user.user_metadata.email_notifications);
    }
    if (typeof user.user_metadata?.sound_notifications === 'boolean') {
      setSoundNotif(user.user_metadata.sound_notifications);
    }
    const v = await findBusinessVenue(user);
    if (v) setVenue(v);
  };

  const updatePreference = async (key, value) => {
    setSavingPref(true);
    setFeedback(null);
    if (key === 'email_notifications') setEmailNotif(value);
    if (key === 'sound_notifications') setSoundNotif(value);

    const { error } = await supabase.auth.updateUser({
      data: { [key]: value }
    });

    setSavingPref(false);
    if (error) {
      setFeedback({ type: 'error', text: 'Tercih kaydedilemedi: ' + error.message });
    } else {
      setFeedback({ type: 'success', text: 'Bildirim tercihiniz kaydedildi.' });
      setTimeout(() => setFeedback(null), 2500);
    }
  };

  const handlePasswordChange = async () => {
    if (!newPassword || newPassword.length < 6) {
      setFeedback({ type: 'error', text: 'Şifre en az 6 karakter olmalıdır.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'error', text: 'Girilen şifreler birbiriyle eşleşmiyor.' });
      return;
    }

    setPasswordLoading(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPasswordLoading(false);

    if (error) {
      setFeedback({ type: 'error', text: 'Şifre değiştirilemedi: ' + error.message });
    } else {
      setFeedback({ type: 'success', text: 'Şifreniz başarıyla güncellendi.' });
      setShowPasswordModal(false);
      setNewPassword('');
      setConfirmPassword('');
    }
  };

  const handleEmailChange = async () => {
    const trimmed = newEmail.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setFeedback({ type: 'error', text: 'Lütfen geçerli bir e-posta adresi girin.' });
      return;
    }
    if (trimmed === userEmail) {
      setShowEmailModal(false);
      return;
    }

    setEmailLoading(true);
    const { error } = await supabase.auth.updateUser({ email: trimmed });
    setEmailLoading(false);

    if (error) {
      setFeedback({ type: 'error', text: 'E-posta güncellenemedi: ' + error.message });
    } else {
      setFeedback({
        type: 'success',
        text: 'E-posta değişikliği talebi alındı. Lütfen yeni e-posta adresinize gelen onay linkine tıklayın.'
      });
      setShowEmailModal(false);
    }
  };

  const handleLogout = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900">Hesap Ayarları</h1>
        <p className="text-slate-500 font-medium text-sm">Hesap güvenliği, bildirimler ve işletme profil ayarlarınızı yönetin.</p>
      </div>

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

      <div className="space-y-6">
        {/* Quick Link to Logo & Profile */}
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-8 py-4 border-b border-slate-100 bg-slate-50/50">
            <h2 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">İşletme Vitrin &amp; Logo</h2>
          </div>
          <button
            onClick={() => navigate('/business/profile')}
            className="w-full text-left"
          >
            <SettingRow
              icon={
                venue?.image_url ? (
                  <img src={venue.image_url} alt="" className="w-12 h-12 rounded-xl object-cover" />
                ) : (
                  <Store size={20} />
                )
              }
              title="Logo, Fotoğraf ve İşletme Bilgileri"
              desc={venue ? `${venue.name} · Logo, çalışma saatleri, adres ve konum linkini düzenleyin` : 'Logo ve mekan bilgilerinizi güncelleyin'}
            />
          </button>
        </div>

        {/* Security Section */}
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-8 py-4 border-b border-slate-100 bg-slate-50/50">
            <h2 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Güvenlik &amp; Giriş</h2>
          </div>
          <div className="divide-y divide-slate-100">
            <button onClick={() => setShowEmailModal(true)} className="w-full text-left">
              <SettingRow
                icon={<Mail size={20} />}
                title="Giriş E-postası"
                desc={userEmail || 'Yükleniyor...'}
              />
            </button>
            <button onClick={() => setShowPasswordModal(true)} className="w-full text-left">
              <SettingRow
                icon={<Lock size={20} />}
                title="Şifre Değiştir"
                desc="Hesap güvenliğiniz için şifrenizi güncelleyin."
              />
            </button>
          </div>
        </div>

        {/* Notifications Section (Persisted to Supabase user_metadata) */}
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-8 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
            <h2 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Bildirim Tercihleri</h2>
            {savingPref && <Loader2 size={14} className="animate-spin text-slate-400" />}
          </div>
          <div className="divide-y divide-slate-100">
            <SettingRow
              icon={<Bell size={20} />}
              title="E-posta Bildirimleri"
              desc="Kampanya özetleri ve duyurular için e-posta alın."
              action={
                <button
                  type="button"
                  disabled={savingPref}
                  onClick={() => updatePreference('email_notifications', !emailNotif)}
                  className={`w-12 h-6 rounded-full relative transition-colors ${emailNotif ? 'bg-emerald-500' : 'bg-slate-200'}`}
                >
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm transition-all ${emailNotif ? 'left-7' : 'left-1'}`} />
                </button>
              }
            />
            <SettingRow
              icon={<Volume2 size={20} />}
              title="Kasa Onay Bildirimleri"
              desc="Panel açıkken yeni QR isteği geldiğinde bildirim göster."
              action={
                <button
                  type="button"
                  disabled={savingPref}
                  onClick={() => updatePreference('sound_notifications', !soundNotif)}
                  className={`w-12 h-6 rounded-full relative transition-colors ${soundNotif ? 'bg-emerald-500' : 'bg-slate-200'}`}
                >
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm transition-all ${soundNotif ? 'left-7' : 'left-1'}`} />
                </button>
              }
            />
          </div>
        </div>

        {/* Account Status / Danger Zone */}
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-8 py-4 border-b border-slate-100 bg-slate-50/50">
            <h2 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Hesap Yönetimi</h2>
          </div>
          <div className="divide-y divide-slate-50">
            <button onClick={handleLogout} className="w-full text-left">
              <SettingRow
                icon={<LogOut size={20} />}
                title="Oturumu Kapat"
                desc="İşletme panelinden güvenli çıkış yapın."
                danger
              />
            </button>
          </div>
        </div>

        <div className="text-center pb-8">
          <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Kampüs Pay İşletme Paneli — © 2026</p>
        </div>
      </div>

      {/* Password Modal */}
      {showPasswordModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-sm shadow-2xl">
            <h3 className="text-xl font-bold text-slate-900 mb-2">Şifre Değiştir</h3>
            <p className="text-sm text-slate-500 mb-6">En az 6 karakterli yeni şifrenizi belirleyin.</p>
            <div className="space-y-3 mb-5">
              <input
                type="password"
                placeholder="Yeni Şifre"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:border-primary"
              />
              <input
                type="password"
                placeholder="Yeni Şifre (Tekrar)"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:border-primary"
              />
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  setShowPasswordModal(false);
                  setNewPassword('');
                  setConfirmPassword('');
                }}
                className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-colors"
              >
                İptal
              </button>
              <button
                onClick={handlePasswordChange}
                disabled={passwordLoading}
                className="flex-1 py-3 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {passwordLoading ? 'Güncelleniyor...' : 'Kaydet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email Modal */}
      {showEmailModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-sm shadow-2xl">
            <h3 className="text-xl font-bold text-slate-900 mb-2">Giriş E-postasını Güncelle</h3>
            <p className="text-sm text-slate-500 mb-6">Yeni e-posta adresinize bir doğrulama bağlantısı gönderilecektir.</p>
            <input
              type="email"
              placeholder="yeni@isletme.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium focus:outline-none focus:border-primary mb-5"
            />
            <div className="flex gap-3">
              <button
                onClick={() => setShowEmailModal(false)}
                className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-colors"
              >
                İptal
              </button>
              <button
                onClick={handleEmailChange}
                disabled={emailLoading}
                className="flex-1 py-3 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {emailLoading ? 'Gönderiliyor...' : 'Güncelle'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BusinessSettings;
