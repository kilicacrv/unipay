import React, { useState, useEffect } from 'react';
import {
  Flag,
  Trash2,
  CheckCircle,
  Loader2,
  MessageCircle,
  Plus,
  Hash
} from 'lucide-react';
import { supabase } from '../../lib/supabase';

const AdminChatModeration = () => {
  const [reports, setReports] = useState([]);
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newChannel, setNewChannel] = useState({
    name: '',
    description: '',
    icon: '📢'
  });
  const [creating, setCreating] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    const [repRes, chRes] = await Promise.all([
      supabase
        .from('chat_reports')
        .select('*')
        .order('created_at', { ascending: false }),
      supabase
        .from('chat_rooms')
        .select('*')
        .eq('type', 'channel')
        .order('created_at', { ascending: true })
    ]);
    if (!repRes.error) setReports(repRes.data || []);
    if (!chRes.error) setChannels(chRes.data || []);
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleDeleteReportedMessage = async (report) => {
    if (!window.confirm('Şikayet edilen mesaj silinsin ve kayıt çözüldü işaretlensin mi?')) return;
    if (report.message_id) {
      await supabase.from('chat_messages').delete().eq('id', report.message_id);
    }
    await supabase
      .from('chat_reports')
      .update({ status: 'islem_yapildi' })
      .eq('id', report.id);
    fetchData();
  };

  const handleMarkReviewed = async (reportId) => {
    await supabase
      .from('chat_reports')
      .update({ status: 'incelendi' })
      .eq('id', reportId);
    fetchData();
  };

  const handleCreateChannel = async (e) => {
    e.preventDefault();
    if (!newChannel.name.trim()) return;
    setCreating(true);
    const { error } = await supabase.from('chat_rooms').insert({
      type: 'channel',
      name: newChannel.name.trim(),
      description: newChannel.description.trim(),
      icon: newChannel.icon || '💬',
      is_official: true,
      last_message_text: 'Yeni resmi kanal açıldı!'
    });
    setCreating(false);
    if (error) {
      alert('Kanal oluşturulamadı: ' + error.message);
    } else {
      setNewChannel({ name: '', description: '', icon: '📢' });
      fetchData();
    }
  };

  const handleDeleteChannel = async (id) => {
    if (!window.confirm('Bu kanalı ve tüm mesajlarını silmek istediğinize emin misiniz?')) return;
    await supabase.from('chat_rooms').delete().eq('id', id);
    fetchData();
  };

  if (loading) {
    return (
      <div className="py-20 flex justify-center text-slate-400">
        <Loader2 size={32} className="animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-black text-slate-900 tracking-tight mb-1 flex items-center gap-2">
          <MessageCircle className="text-primary" /> Kampüs Sohbet Moderasyonu
        </h2>
        <p className="text-slate-500 text-sm">
          Resmi kampüs kanallarını yönetin ve öğrenci şikayetlerini inceleyin.
        </p>
      </div>

      {/* Resmi Kanallar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm h-fit">
          <h3 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
            <Plus size={18} /> Yeni Resmi Kanal Aç
          </h3>
          <form onSubmit={handleCreateChannel} className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={newChannel.icon}
                onChange={(e) =>
                  setNewChannel({ ...newChannel, icon: e.target.value })
                }
                className="w-16 text-center text-lg bg-slate-50 border border-slate-200 rounded-xl py-2.5"
                placeholder="📢"
              />
              <input
                type="text"
                required
                value={newChannel.name}
                onChange={(e) =>
                  setNewChannel({ ...newChannel, name: e.target.value })
                }
                placeholder="Kanal Adı (Örn: Ev Arkadaşı)"
                className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium outline-none focus:border-slate-900"
              />
            </div>
            <input
              type="text"
              value={newChannel.description}
              onChange={(e) =>
                setNewChannel({ ...newChannel, description: e.target.value })
              }
              placeholder="Kısa açıklama"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-slate-900"
            />
            <button
              type="submit"
              disabled={creating}
              className="w-full bg-slate-900 text-white py-3 rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-slate-800 disabled:opacity-50"
            >
              {creating ? 'Oluşturuluyor...' : 'Kanalı Yayınla'}
            </button>
          </form>
        </div>

        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h3 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
            <Hash size={18} /> Aktif Resmi Kanallar ({channels.length})
          </h3>
          <div className="divide-y divide-slate-100">
            {channels.map((ch) => (
              <div
                key={ch.id}
                className="py-3 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center text-lg shrink-0">
                    {ch.icon || '💬'}
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 text-sm truncate">
                      {ch.name}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {ch.description}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteChannel(ch.id)}
                  className="p-2 text-slate-400 hover:text-rose-600 transition-colors"
                  title="Kanalı Sil"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            {channels.length === 0 && (
              <p className="text-sm text-slate-400 py-6 text-center">
                Henüz resmi kanal yok (setup_chat.sql çalıştırıldığında otomatik eklenir).
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Şikayetler */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Flag size={16} className="text-rose-500" /> Mesaj Şikayetleri (
            {reports.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {reports.length === 0 ? (
            <div className="py-14 text-center text-slate-400 text-sm font-medium">
              Şu an bekleyen bir sohbet şikayeti yok.
            </div>
          ) : (
            reports.map((rep) => (
              <div
                key={rep.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                        rep.status === 'bekliyor'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {rep.status}
                    </span>
                    <span className="text-xs text-slate-400">
                      {new Date(rep.created_at).toLocaleString('tr-TR')}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-slate-900">
                    Sebep: {rep.reason}
                  </p>
                  <p className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-xl border border-slate-100">
                    {rep.message_snapshot || 'Mesaj içeriği yok'}
                  </p>
                </div>

                {rep.status === 'bekliyor' && (
                  <div className="flex gap-2 shrink-0">
                    <button
                      onClick={() => handleMarkReviewed(rep.id)}
                      className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1"
                    >
                      <CheckCircle size={14} /> Kapat
                    </button>
                    <button
                      onClick={() => handleDeleteReportedMessage(rep)}
                      className="px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 flex items-center gap-1"
                    >
                      <Trash2 size={14} /> Mesajı Sil
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminChatModeration;
