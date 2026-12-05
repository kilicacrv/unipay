import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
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
  AlertCircle,
  KeyRound,
  Copy,
  QrCode,
  Lock,
  Globe,
  LogIn,
  AtSign,
  SlidersHorizontal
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
  const location = useLocation();

  const [loading, setLoading] = useState(true);
  const [isVerified, setIsVerified] = useState(true);
  const [setupMissing, setSetupMissing] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [myProfile, setMyProfile] = useState(null);
  const [onlineCount, setOnlineCount] = useState(1);

  const [rooms, setRooms] = useState([]);
  const [filterTab, setFilterTab] = useState('all'); // 'all' | 'channels' | 'direct' | 'requests'
  const [searchQuery, setSearchQuery] = useState('');

  // New Chat / Group / Join Modal (Rehbersiz!)
  const [showNewModal, setShowNewModal] = useState(false);
  const [modalTab, setModalTab] = useState('dm'); // 'dm' | 'group' | 'join'
  const [dmCodeInput, setDmCodeInput] = useState('');
  const [groupCodeInput, setGroupCodeInput] = useState('');
  const [modalError, setModalError] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  // Group Form
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupIcon, setGroupIcon] = useState('☕');
  const [selectedMembers, setSelectedMembers] = useState([]);

  // My Code & Privacy Modal
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [dmPolicy, setDmPolicy] = useState('channels_and_code');
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyFeedback, setPrivacyFeedback] = useState(null);

  const copyText = (val, key) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const loadRooms = useCallback(async (uid) => {
    try {
      const [roomsRes, partsRes] = await Promise.all([
        supabase
          .from('chat_rooms')
          .select('*')
          .order('last_message_at', { ascending: false }),
        supabase.from('chat_participants').select('*')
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

      // Sadece mevcut DM odalarındaki karşı profilleri çek (RLS zaten koruyor)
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
    let presenceChannel;

    const init = async () => {
      const {
        data: { user }
      } = await supabase.auth.getUser();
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

      // Kullanıcının kendi profilini senkronize et ve çek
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

        const { data: ownProf } = await supabase
          .from('profiles')
          .select('id, full_name, username, campus_code, dm_policy, university')
          .eq('id', user.id)
          .maybeSingle();

        if (ownProf) {
          setMyProfile(ownProf);
          setUsernameInput(ownProf.username || '');
          setDmPolicy(ownProf.dm_policy || 'channels_and_code');
        }
      } catch (_) {}

      await loadRooms(user.id);

      // URL'den gelen davet kodlarını otomatik yakala (?add=KP-XXXX veya ?join=KPXXXX)
      const params = new URLSearchParams(location.search);
      const addCode = params.get('add');
      const joinCode = params.get('join');
      if (addCode) {
        setDmCodeInput(addCode.toUpperCase());
        setModalTab('dm');
        setShowNewModal(true);
      } else if (joinCode) {
        setGroupCodeInput(joinCode.toUpperCase());
        setModalTab('join');
        setShowNewModal(true);
      }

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

      // Canlı aktif öğrenci sayısı (Presence)
      presenceChannel = supabase.channel('campus_chat_global_presence', {
        config: { presence: { key: user.id } }
      });
      presenceChannel
        .on('presence', { event: 'sync' }, () => {
          const state = presenceChannel.presenceState();
          setOnlineCount(Math.max(1, Object.keys(state).length));
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await presenceChannel.track({ online_at: new Date().toISOString() });
          }
        });
    };

    init();

    return () => {
      if (channel) supabase.removeChannel(channel);
      if (presenceChannel) supabase.removeChannel(presenceChannel);
    };
  }, [navigate, loadRooms, location.search]);

  // Sadece daha önce onaylı DM'in olan arkadaşlar (Grup kurarken yabancılar ASLA listelenmez)
  const myDmContacts = useMemo(() => {
    const seen = new Set();
    const list = [];
    rooms.forEach((r) => {
      if (r.type === 'direct' && r.myStatus === 'accepted' && r.otherProfile?.id) {
        if (!seen.has(r.otherProfile.id)) {
          seen.add(r.otherProfile.id);
          list.push(r.otherProfile);
        }
      }
    });
    return list;
  }, [rooms]);

  const openNewModal = (initialTab = 'dm') => {
    setModalTab(initialTab);
    setModalError('');
    setDmCodeInput('');
    setGroupCodeInput('');
    setSelectedMembers([]);
    setGroupName('');
    setGroupDesc('');
    setShowNewModal(true);
  };

  const handleStartDmByCode = async (e) => {
    e.preventDefault();
    const code = dmCodeInput.trim();
    if (!code || creatingRoom) return;
    setModalError('');
    setCreatingRoom(true);
    try {
      const { data: roomId, error } = await supabase.rpc('start_dm_by_code', {
        p_code: code
      });
      if (error) {
        if (error.message?.includes('start_dm_by_code')) {
          throw new Error(
            'Kodla mesaj özelliği için Supabase üzerinde setup_chat_v2.sql dosyasını çalıştırın.'
          );
        }
        throw error;
      }
      setShowNewModal(false);
      navigate(`/dashboard/sohbet/${roomId}`);
    } catch (err) {
      setModalError(err.message);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoinGroupByCode = async (e) => {
    e.preventDefault();
    const code = groupCodeInput.trim();
    if (!code || creatingRoom) return;
    setModalError('');
    setCreatingRoom(true);
    try {
      const { data: roomId, error } = await supabase.rpc('join_group_by_code', {
        p_code: code
      });
      if (error) {
        if (error.message?.includes('join_group_by_code')) {
          throw new Error(
            'Grup koduyla katılım için Supabase üzerinde setup_chat_v2.sql dosyasını çalıştırın.'
          );
        }
        throw error;
      }
      setShowNewModal(false);
      navigate(`/dashboard/sohbet/${roomId}`);
    } catch (err) {
      setModalError(err.message);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    if (!groupName.trim() || creatingRoom) return;
    setModalError('');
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
      setModalError(err.message);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleSavePrivacy = async (e) => {
    e.preventDefault();
    if (!currentUser) return;
    setSavingPrivacy(true);
    setPrivacyFeedback(null);

    const cleanedUsername = usernameInput
      .trim()
      .replace(/^@+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, '');

    if (cleanedUsername && cleanedUsername.length < 3) {
      setPrivacyFeedback({
        type: 'error',
        text: 'Kullanıcı adı en az 3 karakter olmalıdır (harf, rakam, nokta veya alt çizgi).'
      });
      setSavingPrivacy(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .update({
          username: cleanedUsername || null,
          dm_policy: dmPolicy
        })
        .eq('id', currentUser.id)
        .select('id, full_name, username, campus_code, dm_policy, university')
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new Error('Bu @kullanıcıadı başka bir öğrenci tarafından alınmış.');
        }
        if (error.message?.includes('dm_policy')) {
          throw new Error(
            'Gizlilik ayarları için Supabase üzerinde setup_chat_v2.sql dosyasını çalıştırın.'
          );
        }
        throw error;
      }

      setMyProfile(data);
      setUsernameInput(data.username || '');
      setPrivacyFeedback({
        type: 'success',
        text: 'Gizlilik ve profil kod ayarların kaydedildi!'
      });
    } catch (err) {
      setPrivacyFeedback({ type: 'error', text: err.message });
    } finally {
      setSavingPrivacy(false);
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
      return (
        (r.type === 'direct' && r.myStatus === 'accepted') || r.type === 'group'
      );
    if (filterTab === 'requests')
      return r.type === 'direct' && r.myStatus === 'pending';

    return !(r.type === 'direct' && r.myStatus === 'pending');
  });

  const inviteUrl = myProfile?.campus_code
    ? `${window.location.origin}/dashboard/sohbet?add=${myProfile.campus_code}`
    : '';

  return (
    <div className="min-h-screen bg-slate-50 pb-28 font-sans">
      {/* Header */}
      <header className="bg-slate-900 text-white sticky top-0 z-30 shadow-lg rounded-b-[1.75rem]">
        <div className="max-w-md mx-auto px-5 pt-5 pb-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-primary/20 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                <MessageCircle size={20} />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-black tracking-tight leading-none">
                  Kampüs Sohbet
                </h1>
                <p className="text-[10px] text-slate-400 font-bold mt-1 flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    {onlineCount} aktif
                  </span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-0.5 truncate">
                    <ShieldCheck size={11} className="text-primary shrink-0" />
                    Özel & Güvenli
                  </span>
                </p>
              </div>
            </div>

            {isVerified && !setupMissing && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => {
                    setPrivacyFeedback(null);
                    setShowPrivacyModal(true);
                  }}
                  className="w-10 h-10 bg-white/10 border border-white/10 text-white rounded-2xl flex items-center justify-center hover:bg-white/20 active:scale-95 transition-all"
                  title="Kampüs Kodum & Gizlilik"
                >
                  <QrCode size={18} />
                </button>
                <button
                  onClick={() => openNewModal('dm')}
                  className="w-10 h-10 bg-primary text-slate-950 rounded-2xl flex items-center justify-center shadow-lg hover:brightness-110 active:scale-95 transition-all"
                  title="Kodla Mesaj veya Grup"
                >
                  <Plus size={20} strokeWidth={2.5} />
                </button>
              </div>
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
                  placeholder="Kanallar ve sohbetlerinde ara..."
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
                  { key: 'direct', label: 'Sohbetlerim' },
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
                ve{' '}
                <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">
                  setup_chat_v2.sql
                </code>{' '}
                dosyalarını Supabase SQL Editor üzerinde çalıştırın.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Compact Privacy & Campus Code Strip */}
            {myProfile?.campus_code && filterTab === 'all' && !searchQuery && (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-sm flex items-center justify-between gap-2">
                <div
                  onClick={() => {
                    setPrivacyFeedback(null);
                    setShowPrivacyModal(true);
                  }}
                  className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1"
                >
                  <div className="w-9 h-9 rounded-xl bg-slate-900 text-primary flex items-center justify-center shrink-0">
                    <KeyRound size={16} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                        Kampüs Kodun
                      </span>
                      <span
                        className={`text-[9px] font-black px-1.5 py-0.5 rounded-md ${
                          dmPolicy === 'code_only'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {dmPolicy === 'code_only' ? '🔒 Gizli' : '💬 İstek Açık'}
                      </span>
                    </div>
                    <p className="text-sm font-black text-slate-900 tracking-wider font-mono truncate">
                      {myProfile.campus_code}
                      {myProfile.username ? (
                        <span className="text-[11px] font-sans font-bold text-slate-400 ml-1.5">
                          @{myProfile.username}
                        </span>
                      ) : null}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyText(myProfile.campus_code, 'strip')}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-black flex items-center gap-1 transition-colors"
                  >
                    {copiedKey === 'strip' ? (
                      <>
                        <Check size={12} className="text-emerald-600" /> Kopyalandı
                      </>
                    ) : (
                      <>
                        <Copy size={12} /> Kopyala
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPrivacyFeedback(null);
                      setShowPrivacyModal(true);
                    }}
                    className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
                    title="Gizlilik Ayarları"
                  >
                    <SlidersHorizontal size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Quick Action Strip (Rehbersiz 3 Aksiyon) */}
            {filterTab === 'all' && !searchQuery && (
              <div className="grid grid-cols-3 gap-2 mb-1">
                <button
                  onClick={() => openNewModal('dm')}
                  className="bg-white border border-slate-200/80 rounded-2xl p-2.5 flex flex-col items-center text-center gap-1.5 hover:border-primary transition-all shadow-sm active:scale-[0.98]"
                >
                  <div className="w-8 h-8 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center">
                    <UserPlus size={15} />
                  </div>
                  <div>
                    <p className="text-[11px] font-black text-slate-900 leading-tight">
                      Kodla Mesaj
                    </p>
                    <p className="text-[9px] text-slate-400 font-medium">
                      Arkadaş ekle
                    </p>
                  </div>
                </button>
                <button
                  onClick={() => openNewModal('group')}
                  className="bg-white border border-slate-200/80 rounded-2xl p-2.5 flex flex-col items-center text-center gap-1.5 hover:border-primary transition-all shadow-sm active:scale-[0.98]"
                >
                  <div className="w-8 h-8 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center">
                    <Users size={15} />
                  </div>
                  <div>
                    <p className="text-[11px] font-black text-slate-900 leading-tight">
                      Grup Kur
                    </p>
                    <p className="text-[9px] text-slate-400 font-medium">
                      Kahve / Ders
                    </p>
                  </div>
                </button>
                <button
                  onClick={() => openNewModal('join')}
                  className="bg-white border border-slate-200/80 rounded-2xl p-2.5 flex flex-col items-center text-center gap-1.5 hover:border-primary transition-all shadow-sm active:scale-[0.98]"
                >
                  <div className="w-8 h-8 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center">
                    <LogIn size={15} />
                  </div>
                  <div>
                    <p className="text-[11px] font-black text-slate-900 leading-tight">
                      Gruba Katıl
                    </p>
                    <p className="text-[9px] text-slate-400 font-medium">
                      Davet koduyla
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
                <p className="text-xs text-slate-400 font-medium mb-4 leading-relaxed">
                  {filterTab === 'requests'
                    ? 'Sana Kampüs Koduyla veya kanaldan mesaj isteği geldiğinde burada görünür.'
                    : 'Arkadaşının Kampüs Kodunu girerek özel mesaj başlatabilir veya kampüs kanallarına göz atabilirsin!'}
                </p>
                {filterTab !== 'requests' && (
                  <button
                    onClick={() => openNewModal('dm')}
                    className="bg-slate-900 text-white px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider"
                  >
                    Kodla Mesaj Başlat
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

      {/* ════════════════ NEW CHAT / GROUP / JOIN MODAL (REHBERSİZ!) ════════════════ */}
      {showNewModal && (
        <div className="fixed inset-0 z-[70] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setShowNewModal(false)}
          />
          <div className="relative bg-white rounded-t-[2rem] max-h-[88vh] flex flex-col max-w-md w-full mx-auto shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-300">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900">
                {modalTab === 'dm'
                  ? 'Kampüs Koduyla Mesaj'
                  : modalTab === 'group'
                  ? 'Yeni Grup Oluştur'
                  : 'Davet Koduyla Gruba Katıl'}
              </h2>
              <button
                onClick={() => setShowNewModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            {/* 3-Tab Switcher */}
            <div className="px-5 pt-4">
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-2xl">
                {[
                  { key: 'dm', label: 'Kodla DM' },
                  { key: 'group', label: 'Grup Kur' },
                  { key: 'join', label: 'Gruba Katıl' }
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setModalTab(t.key);
                      setModalError('');
                    }}
                    className={`py-2.5 rounded-xl text-[11px] font-black transition-all ${
                      modalTab === t.key
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {modalError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* TAB 1: CODE-BASED PRIVATE DM */}
              {modalTab === 'dm' && (
                <form onSubmit={handleStartDmByCode} className="space-y-4">
                  <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-2xl p-3.5 flex items-start gap-2.5">
                    <Lock size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                    <p className="text-[11px] text-emerald-900 font-semibold leading-relaxed">
                      Gizlilik gereği öğrenci rehberi kapalıdır. Sadece arkadaşının{' '}
                      <strong>Kampüs Kodunu</strong> veya{' '}
                      <strong>@kullanıcıadını</strong> tam girerek mesaj isteği gönderebilirsin.
                    </p>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                      Arkadaşının Kampüs Kodu veya @KullanıcıAdı
                    </label>
                    <input
                      type="text"
                      required
                      value={dmCodeInput}
                      onChange={(e) => setDmCodeInput(e.target.value)}
                      placeholder="Örn: KP-7H4K2 veya @alperen"
                      className="w-full px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-sm font-black text-slate-900 tracking-wide outline-none focus:border-slate-900"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={!dmCodeInput.trim() || creatingRoom}
                    className="w-full bg-slate-900 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {creatingRoom ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <UserPlus size={16} />
                    )}
                    Mesaj İsteği Gönder
                  </button>

                  {myProfile?.campus_code && (
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                          Senin Kodun (Arkadaşına Ver)
                        </p>
                        <p className="text-sm font-black font-mono text-slate-900">
                          {myProfile.campus_code}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(myProfile.campus_code, 'modal')}
                        className="px-3 py-2 rounded-xl bg-primary text-slate-950 text-[11px] font-black flex items-center gap-1"
                      >
                        {copiedKey === 'modal' ? <Check size={13} /> : <Copy size={13} />}
                        {copiedKey === 'modal' ? 'Kopyalandı' : 'Kopyala'}
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* TAB 2: CREATE GROUP (ONLY EXISTING DM CONTACTS + INVITE CODE) */}
              {modalTab === 'group' && (
                <form
                  id="create-group-form"
                  onSubmit={handleCreateGroup}
                  className="space-y-4"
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

                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">
                      Mevcut Sohbet Arkadaşlarından Ekle (Opsiyonel)
                    </p>
                    {myDmContacts.length === 0 ? (
                      <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3.5 text-xs text-slate-500 font-medium leading-relaxed">
                        Grubu tek başına da oluşturabilirsin! Oluşturunca sana özel{' '}
                        <strong className="text-slate-800">Grup Davet Kodu</strong> çıkacak;
                        arkadaşların o kodla anında katılabilir.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-44 overflow-y-auto">
                        {myDmContacts.map((st) => {
                          const selected = selectedMembers.includes(st.id);
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => toggleMember(st.id)}
                              className={`w-full p-2.5 rounded-2xl border flex items-center justify-between transition-all text-left ${
                                selected
                                  ? 'border-slate-900 bg-slate-900/5'
                                  : 'border-slate-100 hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-9 h-9 rounded-full bg-primary/30 text-slate-900 font-black flex items-center justify-center shrink-0">
                                  {(st.full_name || 'Ö').charAt(0).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-slate-900 truncate">
                                    {st.full_name}
                                  </p>
                                  <p className="text-[10px] text-slate-400 font-medium truncate">
                                    {st.university || 'Doğrulanmış Öğrenci'}
                                  </p>
                                </div>
                              </div>
                              <div
                                className={`w-5 h-5 rounded-full flex items-center justify-center border-2 ${
                                  selected
                                    ? 'bg-slate-900 border-slate-900 text-white'
                                    : 'border-slate-300'
                                }`}
                              >
                                {selected && <Check size={12} />}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </form>
              )}

              {/* TAB 3: JOIN GROUP BY INVITE CODE */}
              {modalTab === 'join' && (
                <form onSubmit={handleJoinGroupByCode} className="space-y-4">
                  <div className="bg-indigo-50/70 border border-indigo-200/70 rounded-2xl p-3.5 text-[11px] text-indigo-900 font-semibold leading-relaxed">
                    Arkadaşının kurduğu gruba girmek için paylaştığı{' '}
                    <strong>6 haneli Grup Davet Kodunu</strong> (Örn: KP4X9M) aşağıya yaz.
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                      Grup Davet Kodu
                    </label>
                    <input
                      type="text"
                      required
                      value={groupCodeInput}
                      onChange={(e) => setGroupCodeInput(e.target.value.toUpperCase())}
                      placeholder="Örn: KP4X9M"
                      className="w-full px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-sm font-black font-mono uppercase tracking-widest text-slate-900 outline-none focus:border-slate-900"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!groupCodeInput.trim() || creatingRoom}
                    className="w-full bg-slate-900 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {creatingRoom ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <LogIn size={16} />
                    )}
                    Gruba Katıl
                  </button>
                </form>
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

      {/* ════════════════ MY CAMPUS CODE & PRIVACY SETTINGS MODAL ════════════════ */}
      {showPrivacyModal && (
        <div className="fixed inset-0 z-[75] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setShowPrivacyModal(false)}
          />
          <div className="relative bg-white rounded-t-[2rem] max-h-[90vh] flex flex-col max-w-md w-full mx-auto shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-300">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <ShieldCheck size={18} className="text-emerald-600" />
                Kampüs Kodum & Gizlilik
              </h2>
              <button
                onClick={() => setShowPrivacyModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSavePrivacy} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* QR + Code Card */}
              <div className="bg-slate-900 text-white rounded-3xl p-5 flex flex-col items-center text-center">
                {inviteUrl && (
                  <div className="bg-white p-3 rounded-2xl mb-3 shadow-lg">
                    <QRCodeSVG value={inviteUrl} size={132} level="M" />
                  </div>
                )}
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  Kişisel Kampüs Kodun
                </p>
                <p className="text-2xl font-black font-mono text-primary tracking-widest mt-0.5 mb-3">
                  {myProfile?.campus_code || 'KP-...'}
                </p>
                <div className="flex gap-2 w-full">
                  <button
                    type="button"
                    onClick={() => copyText(myProfile?.campus_code, 'qr_code')}
                    className="flex-1 bg-white/10 hover:bg-white/20 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5"
                  >
                    {copiedKey === 'qr_code' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedKey === 'qr_code' ? 'Kopyalandı' : 'Kodu Kopyala'}
                  </button>
                  {inviteUrl && (
                    <button
                      type="button"
                      onClick={() => copyText(inviteUrl, 'qr_link')}
                      className="flex-1 bg-primary text-slate-950 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5"
                    >
                      {copiedKey === 'qr_link' ? <Check size={14} /> : <QrCode size={14} />}
                      {copiedKey === 'qr_link' ? 'Kopyalandı' : 'Davet Linki'}
                    </button>
                  )}
                </div>
              </div>

              {/* Optional @username */}
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  İsteğe Bağlı @KullanıcıAdı (Arkadaşların kolayca bulsun)
                </label>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 focus-within:border-slate-900">
                  <AtSign size={15} className="text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="ornek_ogrenci"
                    maxLength={24}
                    className="flex-1 bg-transparent text-sm font-bold text-slate-900 outline-none"
                  />
                </div>
              </div>

              {/* DM Privacy Policy Switch */}
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">
                  Bana Kimler Özel Mesaj İsteği Gönderebilir?
                </label>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setDmPolicy('channels_and_code')}
                    className={`w-full p-3.5 rounded-2xl border-2 text-left flex items-start gap-3 transition-all ${
                      dmPolicy === 'channels_and_code'
                        ? 'border-slate-900 bg-slate-900/5'
                        : 'border-slate-100 hover:border-slate-200'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 mt-0.5">
                      <Globe size={17} />
                    </div>
                    <div className="flex-1">
                      <p className="text-xs font-black text-slate-900">
                        Kampüs Kodum + Ortak Kanallardan İstek
                      </p>
                      <p className="text-[11px] text-slate-500 font-medium leading-snug mt-0.5">
                        Kanallarda yazdığın biri sana mesaj isteği atabilir. Onaylamadan sohbet açılmaz.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDmPolicy('code_only')}
                    className={`w-full p-3.5 rounded-2xl border-2 text-left flex items-start gap-3 transition-all ${
                      dmPolicy === 'code_only'
                        ? 'border-emerald-600 bg-emerald-50/50'
                        : 'border-slate-100 hover:border-slate-200'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                      <Lock size={17} />
                    </div>
                    <div className="flex-1">
                      <p className="text-xs font-black text-slate-900">
                        Sadece Kampüs Kodumu Bilenler (Maksimum Gizlilik)
                      </p>
                      <p className="text-[11px] text-slate-500 font-medium leading-snug mt-0.5">
                        Kanallarda yazsan bile kimse sana özel mesaj isteği atamaz; yalnızca kodunu verdiğin kişiler ulaşabilir.
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {privacyFeedback && (
                <div
                  className={`p-3 rounded-2xl text-xs font-bold border ${
                    privacyFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {privacyFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={savingPrivacy}
                className="w-full bg-slate-900 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
              >
                {savingPrivacy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                Ayarları Kaydet
              </button>
            </form>
          </div>
        </div>
      )}

      <StudentBottomNav />
    </div>
  );
};

export default ChatList;
