import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MessageCircle,
  Search,
  Plus,
  Users,
  Hash,
  X,
  Loader2,
  ShieldCheck,
  Check,
  Sparkles,
  UserPlus,
  AlertCircle
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import StudentBottomNav from '../../components/StudentBottomNav';

const GROUP_ICONS = ['☕', '📚', '🎉', '🍕', '🏀', '🎮', '🎵', '🚗'];

const formatTimeShort = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Dün';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
};

const ChatList = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [isVerified, setIsVerified] = useState(true);
  const [setupMissing, setSetupMissing] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  const [rooms, setRooms] = useState([]);
  const [filterTab, setFilterTab] = useState('all'); // 'all' | 'channels' | 'direct' | 'requests'
  const [searchQuery, setSearchQuery] = useState('');

  // New Chat / Group Modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [modalTab, setModalTab] = useState('dm'); // 'dm' | 'group'
  const [students, setStudents] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);

  // Group Form
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupIcon, setGroupIcon] = useState('☕');
  const [selectedMembers, setSelectedMembers] = useState([]);

  const loadRooms = useCallback(async (uid) => {
    try {
      const [roomsRes, partsRes] = await Promise.all([
        supabase
          .from('chat_rooms')
          .select('*')
          .order('last_message_at', { ascending: false }),
        supabase
          .from('chat_participants')
          .select('*')
      ]);

      if (roomsRes.error) {
        if (
          roomsRes.error.code === '42P01' ||
          roomsRes.error.message?.includes('chat_rooms')
        ) {
          setSetupMissing(true);
          setLoading(false);
          return;
        }
        throw roomsRes.error;
      }

      const allRooms = roomsRes.data || [];
      const allParts = partsRes.data || [];

      // DM'lerdeki karşı kullanıcı profillerini tek sorguda çek
      const otherUserIds = new Set();
      allRooms.forEach((room) => {
        if (room.type === 'direct') {
          const other = allParts.find(
            (p) => p.room_id === room.id && p.user_id !== uid
          );
          if (other) otherUserIds.add(other.user_id);
        }
      });

      let profilesMap = {};
      if (otherUserIds.size > 0) {
        const { data: profData } = await supabase
          .from('profiles')
          .select('id, full_name, university, avatar_url, last_seen_at')
          .in('id', Array.from(otherUserIds));
        (profData || []).forEach((p) => {
          profilesMap[p.id] = p;
        });
      }

      const enriched = allRooms
        .map((room) => {
          const roomParts = allParts.filter((p) => p.room_id === room.id);
          const myPart = roomParts.find((p) => p.user_id === uid);

          if (myPart?.status === 'rejected') return null;

          let displayName = room.name || 'Sohbet';
          let subtitle = room.description || '';
          let otherProfile = null;

          if (room.type === 'direct') {
            const otherPart = roomParts.find((p) => p.user_id !== uid);
            otherProfile = otherPart ? profilesMap[otherPart.user_id] : null;
            displayName = otherProfile?.full_name || 'Kampüs Öğrencisi';
            subtitle = otherProfile?.university || 'Doğrulanmış Öğrenci';
          }

          const hasUnread =
            room.last_message_at &&
            (!myPart?.last_read_at ||
              new Date(room.last_message_at) > new Date(myPart.last_read_at)) &&
            room.type !== 'channel';

          const channelUnread =
            room.type === 'channel' &&
            myPart?.last_read_at &&
            room.last_message_at &&
            new Date(room.last_message_at) > new Date(myPart.last_read_at);

          return {
            ...room,
            displayName,
            subtitle,
            otherProfile,
            myStatus: myPart?.status || 'accepted',
            memberCount: roomParts.length,
            hasUnread: hasUnread || channelUnread
          };
        })
        .filter(Boolean);

      setRooms(enriched);
    } catch (err) {
      console.error('Sohbetler yüklenemedi:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let channel;

    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate('/login');
        return;
      }
      setCurrentUser(user);

      // Öğrenci doğrulaması kontrolü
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

      if (!verified) {
        setLoading(false);
        return;
      }

      // Kullanıcının profilini profiles tablosunda güncel tut
      try {
        await supabase.from('profiles').upsert(
          {
            id: user.id,
            full_name:
              user.user_metadata?.full_name ||
              user.email?.split('@')[0] ||
              'Öğrenci',
            university:
              user.user_metadata?.university || 'Selçuk Üniversitesi',
            is_verified: true,
            last_seen_at: new Date().toISOString()
          },
          { onConflict: 'id' }
        );
      } catch (_) {}

      await loadRooms(user.id);

      // Anlık güncelleme (Realtime)
      channel = supabase
        .channel('chat_list_updates')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'chat_rooms' },
          () => loadRooms(user.id)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'chat_participants' },
          () => loadRooms(user.id)
        )
        .subscribe();
    };

    init();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [navigate, loadRooms]);

  const openNewModal = async (initialTab = 'dm') => {
    setModalTab(initialTab);
    setShowNewModal(true);
    setStudentSearch('');
    setSelectedMembers([]);
    setGroupName('');
    setGroupDesc('');

    if (students.length === 0 && currentUser) {
      setLoadingStudents(true);
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, university, department, is_verified')
        .neq('id', currentUser.id)
        .eq('is_verified', true)
        .order('full_name', { ascending: true })
        .limit(100);
      setStudents(data || []);
      setLoadingStudents(false);
    }
  };

  const startDirectMessage = async (otherUserId) => {
    if (creatingRoom) return;
    setCreatingRoom(true);
    try {
      const { data: roomId, error } = await supabase.rpc(
        'get_or_create_direct_room',
        { other_user_id: otherUserId }
      );
      if (error) throw error;
      setShowNewModal(false);
      navigate(`/dashboard/sohbet/${roomId}`);
    } catch (err) {
      alert('Sohbet başlatılamadı: ' + err.message);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    if (!groupName.trim() || creatingRoom) return;
    setCreatingRoom(true);
    try {
      const { data: roomId, error } = await supabase.rpc('create_group_room', {
        group_name: groupName.trim(),
        group_description: groupDesc.trim(),
        group_icon: groupIcon,
        member_ids: selectedMembers
      });
      if (error) throw error;
      setShowNewModal(false);
      navigate(`/dashboard/sohbet/${roomId}`);
    } catch (err) {
      alert('Grup oluşturulamadı: ' + err.message);
    } finally {
      setCreatingRoom(false);
    }
  };

  const toggleMember = (id) => {
    setSelectedMembers((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const pendingRequestCount = rooms.filter(
    (r) => r.type === 'direct' && r.myStatus === 'pending'
  ).length;

  const filteredRooms = rooms.filter((r) => {
    const matchesSearch =
      !searchQuery ||
      r.displayName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.last_message_text || '')
        .toLowerCase()
        .includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;

    if (filterTab === 'channels') return r.type === 'channel';
    if (filterTab === 'direct')
      return (r.type === 'direct' && r.myStatus === 'accepted') || r.type === 'group';
    if (filterTab === 'requests')
      return r.type === 'direct' && r.myStatus === 'pending';

    // 'all': istekler hariç kanallar, gruplar ve onaylı DM'ler
    return !(r.type === 'direct' && r.myStatus === 'pending');
  });

  const filteredStudents = students.filter(
    (s) =>
      !studentSearch ||
      (s.full_name || '').toLowerCase().includes(studentSearch.toLowerCase()) ||
      (s.university || '').toLowerCase().includes(studentSearch.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-slate-50 pb-28 font-sans">
      {/* Header */}
      <header className="bg-slate-900 text-white sticky top-0 z-30 shadow-lg rounded-b-[1.75rem]">
        <div className="max-w-md mx-auto px-5 pt-5 pb-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-primary/20 border border-primary/30 flex items-center justify-center text-primary">
                <MessageCircle size={20} />
              </div>
              <div>
                <h1 className="text-lg font-black tracking-tight leading-none">
                  Kampüs Sohbet
                </h1>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1 flex items-center gap-1">
                  <ShieldCheck size={11} className="text-emerald-400" />
                  Sadece Doğrulanmış Öğrenciler
                </p>
              </div>
            </div>

            {isVerified && !setupMissing && (
              <button
                onClick={() => openNewModal('dm')}
                className="w-10 h-10 bg-primary text-slate-950 rounded-2xl flex items-center justify-center shadow-lg hover:brightness-110 active:scale-95 transition-all"
                title="Yeni Sohbet veya Grup"
              >
                <Plus size={20} strokeWidth={2.5} />
              </button>
            )}
          </div>

          {isVerified && !setupMissing && (
            <>
              {/* Search Bar */}
              <div className="flex items-center gap-2 bg-white/10 border border-white/10 rounded-2xl px-3.5 py-2.5 focus-within:bg-white/15 transition-all">
                <Search size={15} className="text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Kanal, grup veya kişi ara..."
                  className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-400 outline-none font-medium"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="text-slate-400 hover:text-white"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Filter Tabs */}
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {[
                  { key: 'all', label: 'Tümü' },
                  { key: 'channels', label: 'Kanallar' },
                  { key: 'direct', label: 'Sohbetler' },
                  {
                    key: 'requests',
                    label: 'İstekler',
                    badge: pendingRequestCount
                  }
                ].map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setFilterTab(tab.key)}
                    className={`px-3.5 py-1.5 rounded-full text-[11px] font-black whitespace-nowrap flex items-center gap-1.5 transition-all ${
                      filterTab === tab.key
                        ? 'bg-primary text-slate-950 shadow-sm'
                        : 'bg-white/10 text-slate-300 hover:bg-white/15'
                    }`}
                  >
                    {tab.label}
                    {tab.badge > 0 && (
                      <span className="bg-rose-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full leading-none">
                        {tab.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </header>

      {/* Body */}
      <main className="max-w-md mx-auto px-4 pt-4">
        {loading ? (
          <div className="py-24 flex flex-col items-center text-slate-300">
            <Loader2 size={36} className="animate-spin mb-3" />
            <p className="text-xs font-black uppercase tracking-widest">
              Sohbetler Yükleniyor
            </p>
          </div>
        ) : !isVerified ? (
          <div className="bg-white rounded-[2rem] border border-slate-200 p-8 text-center shadow-sm mt-6">
            <div className="w-16 h-16 bg-amber-50 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <ShieldCheck size={32} />
            </div>
            <h2 className="text-lg font-black text-slate-900 mb-2">
              Öğrenci Doğrulaması Gerekli
            </h2>
            <p className="text-xs text-slate-500 font-medium leading-relaxed mb-6">
              Kampüs Sohbet yalnızca onaylanmış üniversite öğrencilerine açık
              güvenli bir topluluktur. Hesabını doğrulayarak hemen katılabilirsin.
            </p>
            <button
              onClick={() => navigate('/dogrulama')}
              className="w-full bg-slate-900 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-slate-800 transition-all"
            >
              Öğrenciliğimi Doğrula
            </button>
          </div>
        ) : setupMissing ? (
          <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 mt-4 flex items-start gap-3">
            <AlertCircle size={22} className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-black text-amber-900 text-sm mb-1">
                Sohbet Veritabanı Kurulumu Bekleniyor
              </h3>
              <p className="text-xs text-amber-800 font-medium leading-relaxed">
                Sohbet modülünü aktif etmek için proje dizinindeki{' '}
                <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">
                  setup_chat.sql
                </code>{' '}
                dosyasını Supabase SQL Editor üzerinde çalıştırın.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {/* Quick Action Strip */}
            {filterTab === 'all' && !searchQuery && (
              <div className="grid grid-cols-2 gap-2.5 mb-3">
                <button
                  onClick={() => openNewModal('dm')}
                  className="bg-white border border-slate-200/80 rounded-2xl p-3 flex items-center gap-2.5 hover:border-primary transition-all shadow-sm active:scale-[0.98]"
                >
                  <div className="w-9 h-9 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center shrink-0">
                    <UserPlus size={17} />
                  </div>
                  <div className="text-left">
                    <p className="text-xs font-black text-slate-900 leading-tight">
                      Yeni Mesaj
                    </p>
                    <p className="text-[10px] text-slate-400 font-medium">
                      Öğrenci bul
                    </p>
                  </div>
                </button>
                <button
                  onClick={() => openNewModal('group')}
                  className="bg-white border border-slate-200/80 rounded-2xl p-3 flex items-center gap-2.5 hover:border-primary transition-all shadow-sm active:scale-[0.98]"
                >
                  <div className="w-9 h-9 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center shrink-0">
                    <Users size={17} />
                  </div>
                  <div className="text-left">
                    <p className="text-xs font-black text-slate-900 leading-tight">
                      Grup Kur
                    </p>
                    <p className="text-[10px] text-slate-400 font-medium">
                      Kahve / Ders
                    </p>
                  </div>
                </button>
              </div>
            )}

            {filteredRooms.length === 0 ? (
              <div className="bg-white rounded-[2rem] border border-slate-200/70 p-10 text-center mt-4">
                <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto mb-3 text-slate-400">
                  <MessageCircle size={26} />
                </div>
                <p className="text-sm font-black text-slate-800 mb-1">
                  {filterTab === 'requests'
                    ? 'Bekleyen mesaj isteği yok'
                    : 'Henüz sohbet bulunamadı'}
                </p>
                <p className="text-xs text-slate-400 font-medium mb-4">
                  {filterTab === 'requests'
                    ? 'Yeni bir öğrenci sana mesaj attığında burada görünür.'
                    : 'Kampüs kanallarına göz at veya arkadaşlarına mesaj başlat!'}
                </p>
                {filterTab !== 'requests' && (
                  <button
                    onClick={() => openNewModal('dm')}
                    className="bg-slate-900 text-white px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider"
                  >
                    Sohbet Başlat
                  </button>
                )}
              </div>
            ) : (
              filteredRooms.map((room) => (
                <div
                  key={room.id}
                  onClick={() => navigate(`/dashboard/sohbet/${room.id}`)}
                  className="bg-white rounded-2xl p-3.5 border border-slate-100 hover:border-slate-200 shadow-sm flex items-center gap-3.5 cursor-pointer active:scale-[0.99] transition-all"
                >
                  {/* Avatar */}
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 text-xl font-black relative ${
                      room.type === 'channel'
                        ? 'bg-slate-900 text-white'
                        : room.type === 'group'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-primary text-slate-950'
                    }`}
                  >
                    {room.type === 'direct'
                      ? room.displayName.charAt(0).toUpperCase()
                      : room.icon || '💬'}
                    {room.is_official && (
                      <span
                        title="Resmi Kampüs Kanalı"
                        className="absolute -bottom-1 -right-1 w-5 h-5 bg-emerald-500 text-white rounded-full flex items-center justify-center border-2 border-white"
                      >
                        <Sparkles size={10} />
                      </span>
                    )}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {room.type === 'channel' && (
                          <Hash size={13} className="text-slate-400 shrink-0" />
                        )}
                        <h3 className="font-bold text-slate-900 text-sm truncate">
                          {room.displayName}
                        </h3>
                      </div>
                      <span
                        className={`text-[10px] shrink-0 font-bold ${
                          room.hasUnread ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      >
                        {formatTimeShort(room.last_message_at)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500 truncate font-medium">
                        {room.last_message_text || room.subtitle || 'Mesaj yok'}
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {room.type === 'direct' && room.myStatus === 'pending' && (
                          <span className="bg-amber-100 text-amber-700 text-[9px] font-black px-2 py-0.5 rounded-full uppercase">
                            İstek
                          </span>
                        )}
                        {room.hasUnread && (
                          <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full shadow-sm" />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {/* New Chat / Group Bottom Sheet Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-[70] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setShowNewModal(false)}
          />
          <div className="relative bg-white rounded-t-[2rem] max-h-[85vh] flex flex-col max-w-md w-full mx-auto shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-300">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900">
                {modalTab === 'dm' ? 'Yeni Mesaj Başlat' : 'Yeni Grup Oluştur'}
              </h2>
              <button
                onClick={() => setShowNewModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Switcher */}
            <div className="px-5 pt-4">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-2xl">
                <button
                  type="button"
                  onClick={() => setModalTab('dm')}
                  className={`py-2.5 rounded-xl text-xs font-black transition-all ${
                    modalTab === 'dm'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  Birebir Sohbet (DM)
                </button>
                <button
                  type="button"
                  onClick={() => setModalTab('group')}
                  className={`py-2.5 rounded-xl text-xs font-black transition-all ${
                    modalTab === 'group'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  Grup Oluştur
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {modalTab === 'group' && (
                <form
                  id="create-group-form"
                  onSubmit={handleCreateGroup}
                  className="space-y-3 pb-3 border-b border-slate-100"
                >
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    {GROUP_ICONS.map((ic) => (
                      <button
                        key={ic}
                        type="button"
                        onClick={() => setGroupIcon(ic)}
                        className={`w-10 h-10 rounded-xl text-lg flex items-center justify-center shrink-0 border-2 transition-all ${
                          groupIcon === ic
                            ? 'border-slate-900 bg-primary/20 scale-105'
                            : 'border-slate-100 bg-slate-50'
                        }`}
                      >
                        {ic}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    required
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="Grup adı (Örn: Bosna Kahve Ekibi)"
                    className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                  />
                  <input
                    type="text"
                    value={groupDesc}
                    onChange={(e) => setGroupDesc(e.target.value)}
                    placeholder="Kısa açıklama (opsiyonel)"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 outline-none focus:border-slate-900"
                  />
                </form>
              )}

              {/* Student Search */}
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                <Search size={15} className="text-slate-400" />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Öğrenci adı veya üniversite ara..."
                  className="flex-1 bg-transparent text-sm font-medium outline-none text-slate-900"
                />
              </div>

              {loadingStudents ? (
                <div className="py-10 flex justify-center text-slate-300">
                  <Loader2 size={28} className="animate-spin" />
                </div>
              ) : filteredStudents.length === 0 ? (
                <p className="text-center text-xs font-bold text-slate-400 py-8">
                  Eşleşen doğrulanmış öğrenci bulunamadı.
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredStudents.map((st) => {
                    const selected = selectedMembers.includes(st.id);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        disabled={creatingRoom}
                        onClick={() =>
                          modalTab === 'dm'
                            ? startDirectMessage(st.id)
                            : toggleMember(st.id)
                        }
                        className={`w-full p-3 rounded-2xl border flex items-center justify-between transition-all text-left ${
                          selected
                            ? 'border-slate-900 bg-slate-900/5'
                            : 'border-slate-100 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-primary/30 text-slate-900 font-black flex items-center justify-center shrink-0">
                            {(st.full_name || 'Ö').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">
                              {st.full_name}
                            </p>
                            <p className="text-[11px] text-slate-400 font-medium truncate">
                              {st.university || 'Selçuk Üniversitesi'}
                            </p>
                          </div>
                        </div>

                        {modalTab === 'group' ? (
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center border-2 ${
                              selected
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : 'border-slate-300'
                            }`}
                          >
                            {selected && <Check size={13} />}
                          </div>
                        ) : (
                          <span className="text-[10px] font-black text-slate-900 bg-primary px-2.5 py-1 rounded-lg uppercase">
                            Mesaj
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {modalTab === 'group' && (
              <div className="p-4 border-t border-slate-100 bg-white">
                <button
                  type="submit"
                  form="create-group-form"
                  disabled={!groupName.trim() || creatingRoom}
                  className="w-full bg-slate-900 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {creatingRoom ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Users size={16} />
                  )}
                  Grubu Oluştur ({selectedMembers.length + 1} Kişi)
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <StudentBottomNav />
    </div>
  );
};

export default ChatList;
