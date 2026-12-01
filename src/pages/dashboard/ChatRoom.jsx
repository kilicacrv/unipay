import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Send,
  Plus,
  Image as ImageIcon,
  MapPin,
  X,
  Check,
  CheckCheck,
  Reply,
  Flag,
  Trash2,
  MoreVertical,
  Ban,
  LogOut,
  Loader2,
  Search,
  Sparkles,
  ExternalLink,
  Hash
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatDiscountShort } from '../../lib/discountFormat';

const SENDER_COLORS = [
  'text-emerald-600',
  'text-blue-600',
  'text-violet-600',
  'text-amber-600',
  'text-rose-600',
  'text-cyan-600',
  'text-fuchsia-600'
];

const getSenderColor = (id) => {
  if (!id) return 'text-slate-700';
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = id.charCodeAt(i) + ((hash << 5) - hash);
  }
  return SENDER_COLORS[Math.abs(hash) % SENDER_COLORS.length];
};

const formatClock = (iso) => {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit'
  });
};

const getDayLabel = (iso) => {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Bugün';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Dün';
  return d.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric'
  });
};

// Tarayıcıda görsel sıkıştırma (maks. 1200px, JPEG 0.78 kalite)
const compressImage = (file) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1200;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Görsel sıkıştırılamadı.'));
        },
        'image/jpeg',
        0.78
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Görsel okunamadı.'));
    };
    img.src = url;
  });

const ChatRoom = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [myName, setMyName] = useState('Öğrenci');
  const [room, setRoom] = useState(null);
  const [otherUser, setOtherUser] = useState(null);
  const [myParticipant, setMyParticipant] = useState(null);
  const [otherLastReadAt, setOtherLastReadAt] = useState(null);
  const [messages, setMessages] = useState([]);

  // Composer State
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showRoomMenu, setShowRoomMenu] = useState(false);
  const [activeMessageMenu, setActiveMessageMenu] = useState(null);
  const [zoomImage, setZoomImage] = useState(null);

  // Venue Share Picker
  const [showVenueModal, setShowVenueModal] = useState(false);
  const [venues, setVenues] = useState([]);
  const [venueSearch, setVenueSearch] = useState('');
  const [loadingVenues, setLoadingVenues] = useState(false);

  // Presence (Online + Typing)
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const presenceChannelRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  const scrollToBottom = useCallback((smooth = true) => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({
        behavior: smooth ? 'smooth' : 'auto'
      });
    }, 60);
  }, []);

  const markAsRead = useCallback(
    async (uid) => {
      if (!uid || !roomId) return;
      try {
        await supabase
          .from('chat_participants')
          .update({ last_read_at: new Date().toISOString() })
          .eq('room_id', roomId)
          .eq('user_id', uid);
      } catch (_) {}
    },
    [roomId]
  );

  useEffect(() => {
    let msgChannel;
    let presenceChannel;

    const init = async () => {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate('/login');
        return;
      }
      setCurrentUser(user);
      const displayName =
        user.user_metadata?.full_name ||
        user.email?.split('@')[0] ||
        'Öğrenci';
      setMyName(displayName);

      // 1. Odayı çek
      const { data: roomData, error: roomErr } = await supabase
        .from('chat_rooms')
        .select('*')
        .eq('id', roomId)
        .maybeSingle();

      if (roomErr || !roomData) {
        alert('Sohbet odası bulunamadı veya erişim izniniz yok.');
        navigate('/dashboard/sohbet');
        return;
      }
      setRoom(roomData);

      // 2. Katılımcıları çek; resmi kanalsa otomatik katıl
      const { data: parts } = await supabase
        .from('chat_participants')
        .select('*')
        .eq('room_id', roomId);

      let mine = (parts || []).find((p) => p.user_id === user.id);
      if (!mine && roomData.type === 'channel') {
        const { data: joined } = await supabase
          .from('chat_participants')
          .upsert(
            {
              room_id: roomId,
              user_id: user.id,
              role: 'member',
              status: 'accepted',
              last_read_at: new Date().toISOString()
            },
            { onConflict: 'room_id,user_id' }
          )
          .select()
          .maybeSingle();
        mine = joined;
      }
      setMyParticipant(mine || null);

      if (roomData.type === 'direct') {
        const other = (parts || []).find((p) => p.user_id !== user.id);
        if (other) {
          setOtherLastReadAt(other.last_read_at);
          const { data: prof } = await supabase
            .from('profiles')
            .select('id, full_name, university, last_seen_at')
            .eq('id', other.user_id)
            .maybeSingle();
          setOtherUser(prof || { id: other.user_id, full_name: 'Öğrenci' });
        }
      }

      // 3. Mesajları çek (son 80 mesaj)
      const { data: msgData } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('room_id', roomId)
        .order('created_at', { ascending: false })
        .limit(80);

      setMessages((msgData || []).reverse());
      setLoading(false);
      scrollToBottom(false);

      // Okundu işaretle
      markAsRead(user.id);

      // 4. Realtime mesaj dinleme
      msgChannel = supabase
        .channel(`room_messages_${roomId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'chat_messages',
            filter: `room_id=eq.${roomId}`
          },
          (payload) => {
            setMessages((prev) => {
              if (prev.some((m) => m.id === payload.new.id)) return prev;
              return [...prev, payload.new];
            });
            scrollToBottom(true);
            if (payload.new.sender_id !== user.id) {
              markAsRead(user.id);
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'DELETE',
            schema: 'public',
            table: 'chat_messages',
            filter: `room_id=eq.${roomId}`
          },
          (payload) => {
            setMessages((prev) => prev.filter((m) => m.id !== payload.old.id));
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'chat_participants',
            filter: `room_id=eq.${roomId}`
          },
          (payload) => {
            if (payload.new.user_id !== user.id) {
              setOtherLastReadAt(payload.new.last_read_at);
            }
          }
        )
        .subscribe();

      // 5. Presence (Çevrimiçi & Yazıyor...)
      presenceChannel = supabase.channel(`room_presence_${roomId}`, {
        config: { presence: { key: user.id } }
      });

      presenceChannel
        .on('presence', { event: 'sync' }, () => {
          const state = presenceChannel.presenceState();
          const allOnline = [];
          const allTyping = [];
          Object.entries(state).forEach(([uid, entries]) => {
            const latest = entries[entries.length - 1];
            allOnline.push(uid);
            if (uid !== user.id && latest?.typing) {
              allTyping.push(latest.name || 'Biri');
            }
          });
          setOnlineUsers(allOnline);
          setTypingUsers(allTyping);
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await presenceChannel.track({
              name: displayName,
              typing: false,
              online_at: new Date().toISOString()
            });
          }
        });

      presenceChannelRef.current = presenceChannel;
    };

    init();

    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (msgChannel) supabase.removeChannel(msgChannel);
      if (presenceChannel) supabase.removeChannel(presenceChannel);
    };
  }, [roomId, navigate, scrollToBottom, markAsRead]);

  const broadcastTyping = (isTyping) => {
    if (!presenceChannelRef.current) return;
    presenceChannelRef.current.track({
      name: myName,
      typing: isTyping,
      online_at: new Date().toISOString()
    });
  };

  const handleTextChange = (val) => {
    setText(val);
    broadcastTyping(val.trim().length > 0);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      broadcastTyping(false);
    }, 2200);
  };

  const sendMessagePayload = async (payload) => {
    if (!currentUser) return;
    setSending(true);
    try {
      const insertObj = {
        room_id: roomId,
        sender_id: currentUser.id,
        sender_name: myName,
        reply_to_id: replyTo?.id || null,
        reply_preview: replyTo
          ? {
              sender_name: replyTo.sender_name,
              content:
                replyTo.message_type === 'image'
                  ? '📷 Fotoğraf'
                  : replyTo.message_type === 'venue_share'
                  ? `📍 ${replyTo.venue_snapshot?.name || 'Mekan'}`
                  : (replyTo.content || '').slice(0, 90)
            }
          : null,
        ...payload
      };

      const { data, error } = await supabase
        .from('chat_messages')
        .insert(insertObj)
        .select()
        .single();

      if (error) throw error;

      // Optimistic ekleme (Realtime gelene kadar anlık his)
      setMessages((prev) =>
        prev.some((m) => m.id === data.id) ? prev : [...prev, data]
      );
      setReplyTo(null);
      scrollToBottom(true);

      // Eğer pending bir isteğe yanıt verdiysek otomatik kabul et
      if (myParticipant?.status === 'pending') {
        await handleAcceptRequest();
      }
    } catch (err) {
      alert('Mesaj gönderilemedi: ' + err.message);
    } finally {
      setSending(false);
      broadcastTyping(false);
    }
  };

  const handleSendText = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setText('');
    await sendMessagePayload({
      content: trimmed,
      message_type: 'text'
    });
  };

  const handleImagePick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentUser) return;
    if (!file.type.startsWith('image/')) {
      alert('Lütfen geçerli bir görsel dosyası seçin.');
      return;
    }

    setShowAttachMenu(false);
    setUploadingImage(true);
    try {
      const compressed = await compressImage(file);
      const filePath = `${roomId}/${currentUser.id}-${Date.now()}.jpg`;

      const { error: upErr } = await supabase.storage
        .from('chat-media')
        .upload(filePath, compressed, { contentType: 'image/jpeg' });

      if (upErr) throw upErr;

      const { data: { publicUrl } } = supabase.storage
        .from('chat-media')
        .getPublicUrl(filePath);

      await sendMessagePayload({
        content: '',
        message_type: 'image',
        media_url: publicUrl
      });
    } catch (err) {
      alert('Fotoğraf gönderilemedi: ' + err.message);
    } finally {
      setUploadingImage(false);
    }
  };

  const openVenuePicker = async () => {
    setShowAttachMenu(false);
    setShowVenueModal(true);
    setVenueSearch('');
    if (venues.length === 0) {
      setLoadingVenues(true);
      const { data } = await supabase
        .from('venues')
        .select('id, name, category, image_url, address, discounts(*)')
        .order('name', { ascending: true });
      setVenues(data || []);
      setLoadingVenues(false);
    }
  };

  const handleShareVenue = async (venue) => {
    const activeDiscounts = (venue.discounts || []).filter(
      (d) => d.is_active !== false
    );
    const discountLabel = activeDiscounts[0]
      ? formatDiscountShort(activeDiscounts[0])
      : 'Öğrenci Dostu Mekan';

    setShowVenueModal(false);
    await sendMessagePayload({
      content: `${venue.name} mekanını paylaştı`,
      message_type: 'venue_share',
      venue_id: String(venue.id),
      venue_snapshot: {
        id: venue.id,
        name: venue.name,
        category: venue.category,
        image_url: venue.image_url,
        address: venue.address,
        discount_label: discountLabel
      }
    });
  };

  const handleAcceptRequest = async () => {
    if (!currentUser) return;
    await supabase
      .from('chat_participants')
      .update({ status: 'accepted' })
      .eq('room_id', roomId)
      .eq('user_id', currentUser.id);
    setMyParticipant((prev) => (prev ? { ...prev, status: 'accepted' } : prev));
  };

  const handleRejectAndBlock = async () => {
    if (!currentUser || !otherUser) return;
    if (!window.confirm(`${otherUser.full_name} kullanıcısını engellemek ve bu isteği reddetmek istiyor musunuz?`)) return;
    await supabase
      .from('user_blocks')
      .upsert({ blocker_id: currentUser.id, blocked_id: otherUser.id });
    await supabase
      .from('chat_participants')
      .update({ status: 'rejected' })
      .eq('room_id', roomId)
      .eq('user_id', currentUser.id);
    navigate('/dashboard/sohbet');
  };

  const handleLeaveGroup = async () => {
    if (!currentUser) return;
    if (!window.confirm('Bu sohbet grubundan ayrılmak istiyor musunuz?')) return;
    await supabase
      .from('chat_participants')
      .delete()
      .eq('room_id', roomId)
      .eq('user_id', currentUser.id);
    navigate('/dashboard/sohbet');
  };

  const handleDeleteMessage = async (msgId) => {
    setActiveMessageMenu(null);
    await supabase.from('chat_messages').delete().eq('id', msgId);
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
  };

  const handleReportMessage = async (msg) => {
    setActiveMessageMenu(null);
    const reason = window.prompt(
      'Bu mesajı neden bildiriyorsunuz? (Örn: Hakaret, spam, rahatsız edici içerik)'
    );
    if (!reason || !reason.trim()) return;

    const { error } = await supabase.from('chat_reports').insert({
      message_id: msg.id,
      room_id: roomId,
      reporter_id: currentUser.id,
      reported_user_id: msg.sender_id,
      message_snapshot: `${msg.sender_name}: ${msg.content || msg.message_type}`,
      reason: reason.trim()
    });
    if (error) {
      alert('Bildirim gönderilemedi: ' + error.message);
    } else {
      alert('Bildiriminiz yönetici ekibine iletildi. Teşekkürler.');
    }
  };

  const handleStartDmWithSender = async (senderId) => {
    if (!currentUser || senderId === currentUser.id) return;
    try {
      const { data: dmRoomId, error } = await supabase.rpc(
        'get_or_create_direct_room',
        { other_user_id: senderId }
      );
      if (error) throw error;
      navigate(`/dashboard/sohbet/${dmRoomId}`);
    } catch (err) {
      alert(err.message);
    }
  };

  const roomTitle =
    room?.type === 'direct'
      ? otherUser?.full_name || 'Sohbet'
      : room?.name || 'Kampüs Sohbet';

  const isOtherOnline =
    room?.type === 'direct' && otherUser && onlineUsers.includes(otherUser.id);

  const statusLine =
    typingUsers.length > 0
      ? `${typingUsers[0]} yazıyor...`
      : room?.type === 'direct'
      ? isOtherOnline
        ? 'Çevrimiçi'
        : otherUser?.university || 'Doğrulanmış Öğrenci'
      : `${onlineUsers.length} kişi çevrimiçi`;

  const filteredVenues = venues.filter(
    (v) =>
      !venueSearch ||
      (v.name || '').toLowerCase().includes(venueSearch.toLowerCase()) ||
      (v.category || '').toLowerCase().includes(venueSearch.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-[80] bg-[#efeae2] flex flex-col font-sans max-w-2xl mx-auto shadow-2xl">
      {/* Subtle WhatsApp-style background texture */}
      <div
        className="absolute inset-0 opacity-[0.04] pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(#0f172a 1px, transparent 1px), radial-gradient(#0f172a 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          backgroundPosition: '0 0, 12px 12px'
        }}
      />

      {/* Top Bar */}
      <header className="bg-slate-900 text-white px-3 py-3 flex items-center justify-between gap-2 relative z-20 shadow-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => navigate('/dashboard/sohbet')}
            className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center shrink-0 transition-colors"
          >
            <ArrowLeft size={20} />
          </button>

          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 font-black text-lg relative ${
              room?.type === 'direct'
                ? 'bg-primary text-slate-950'
                : 'bg-white/10 text-white'
            }`}
          >
            {room?.type === 'direct'
              ? roomTitle.charAt(0).toUpperCase()
              : room?.icon || <Hash size={18} />}
            {isOtherOnline && (
              <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-400 rounded-full border-2 border-slate-900" />
            )}
          </div>

          <div className="min-w-0">
            <h1 className="font-bold text-sm leading-tight truncate">
              {roomTitle}
            </h1>
            <p
              className={`text-[11px] font-medium truncate ${
                typingUsers.length > 0
                  ? 'text-primary font-bold'
                  : isOtherOnline
                  ? 'text-emerald-400'
                  : 'text-slate-400'
              }`}
            >
              {statusLine}
            </p>
          </div>
        </div>

        <div className="relative">
          <button
            onClick={() => setShowRoomMenu((v) => !v)}
            className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center"
          >
            <MoreVertical size={18} />
          </button>
          {showRoomMenu && (
            <div className="absolute right-0 top-11 w-48 bg-white text-slate-900 rounded-2xl shadow-xl border border-slate-100 py-1.5 z-50">
              {room?.type === 'direct' && otherUser && (
                <button
                  onClick={() => {
                    setShowRoomMenu(false);
                    handleRejectAndBlock();
                  }}
                  className="w-full px-4 py-2.5 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2"
                >
                  <Ban size={14} /> Kullanıcıyı Engelle
                </button>
              )}
              {room?.type === 'group' && (
                <button
                  onClick={() => {
                    setShowRoomMenu(false);
                    handleLeaveGroup();
                  }}
                  className="w-full px-4 py-2.5 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2"
                >
                  <LogOut size={14} /> Gruptan Ayrıl
                </button>
              )}
              <button
                onClick={() => {
                  setShowRoomMenu(false);
                  navigate('/dashboard/sohbet');
                }}
                className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-600 hover:bg-slate-50 flex items-center gap-2"
              >
                <ArrowLeft size={14} /> Sohbet Listesine Dön
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Pending DM Request Banner */}
      {room?.type === 'direct' && myParticipant?.status === 'pending' && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 relative z-10">
          <p className="text-xs font-bold text-amber-900">
            <strong>{otherUser?.full_name || 'Bu öğrenci'}</strong> sana mesaj isteği gönderdi.
          </p>
          <div className="flex gap-2 shrink-0">
            <button
              onClick={handleRejectAndBlock}
              className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-rose-600 text-[11px] font-black"
            >
              Reddet & Engelle
            </button>
            <button
              onClick={handleAcceptRequest}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black"
            >
              Kabul Et
            </button>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div
        className="flex-1 overflow-y-auto px-3 py-4 space-y-2 relative z-10"
        onClick={() => {
          setShowAttachMenu(false);
          setShowRoomMenu(false);
          setActiveMessageMenu(null);
        }}
      >
        {loading ? (
          <div className="h-full flex items-center justify-center text-slate-400">
            <Loader2 size={32} className="animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <div className="bg-white/90 backdrop-blur-sm border border-slate-200/80 rounded-3xl px-6 py-5 shadow-sm max-w-xs">
              <p className="text-2xl mb-2">{room?.icon || '👋'}</p>
              <p className="text-sm font-black text-slate-800 mb-1">
                Sohbeti Başlat!
              </p>
              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                {room?.description ||
                  'İlk mesajı yazabilir veya + butonundan kampüsteki favori mekanını paylaşabilirsin.'}
              </p>
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isMine = msg.sender_id === currentUser?.id;
            const prevMsg = messages[idx - 1];
            const showDateSep =
              !prevMsg ||
              new Date(prevMsg.created_at).toDateString() !==
                new Date(msg.created_at).toDateString();
            const showSenderName =
              !isMine &&
              room?.type !== 'direct' &&
              (!prevMsg || prevMsg.sender_id !== msg.sender_id || showDateSep);

            const isReadByOther =
              isMine &&
              room?.type === 'direct' &&
              otherLastReadAt &&
              new Date(otherLastReadAt) >= new Date(msg.created_at);

            return (
              <React.Fragment key={msg.id}>
                {showDateSep && (
                  <div className="flex justify-center my-3">
                    <span className="bg-white/90 text-slate-500 text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full shadow-sm border border-slate-200/60">
                      {getDayLabel(msg.created_at)}
                    </span>
                  </div>
                )}

                <div
                  className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveMessageMenu(
                        activeMessageMenu === msg.id ? null : msg.id
                      );
                    }}
                    className={`relative max-w-[82%] sm:max-w-[72%] rounded-2xl px-3.5 py-2 shadow-sm cursor-pointer transition-all ${
                      isMine
                        ? 'bg-slate-900 text-white rounded-br-sm'
                        : 'bg-white text-slate-900 rounded-bl-sm border border-slate-100'
                    }`}
                  >
                    {/* Sender name in groups/channels */}
                    {showSenderName && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (
                            window.confirm(
                              `${msg.sender_name} ile birebir sohbet başlatılsın mı?`
                            )
                          ) {
                            handleStartDmWithSender(msg.sender_id);
                          }
                        }}
                        className={`text-[11px] font-black mb-1 block hover:underline ${getSenderColor(
                          msg.sender_id
                        )}`}
                      >
                        {msg.sender_name}
                      </button>
                    )}

                    {/* Reply Quote */}
                    {msg.reply_preview && (
                      <div
                        className={`mb-1.5 px-2.5 py-1.5 rounded-xl border-l-4 text-[11px] ${
                          isMine
                            ? 'bg-white/10 border-primary text-slate-200'
                            : 'bg-slate-50 border-primary text-slate-600'
                        }`}
                      >
                        <p className="font-black text-[10px] text-primary">
                          {msg.reply_preview.sender_name}
                        </p>
                        <p className="truncate opacity-80">
                          {msg.reply_preview.content}
                        </p>
                      </div>
                    )}

                    {/* Message Body by Type */}
                    {msg.message_type === 'image' && msg.media_url ? (
                      <img
                        src={msg.media_url}
                        alt="Paylaşılan görsel"
                        onClick={(e) => {
                          e.stopPropagation();
                          setZoomImage(msg.media_url);
                        }}
                        className="rounded-xl max-h-64 w-full object-cover mb-1 bg-slate-800/20"
                      />
                    ) : msg.message_type === 'venue_share' &&
                      msg.venue_snapshot ? (
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/mekan/${msg.venue_id}`);
                        }}
                        className={`rounded-xl overflow-hidden border my-1 min-w-[210px] ${
                          isMine
                            ? 'bg-white/10 border-white/15'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        {msg.venue_snapshot.image_url && (
                          <img
                            src={msg.venue_snapshot.image_url}
                            alt={msg.venue_snapshot.name}
                            className="w-full h-28 object-cover"
                          />
                        )}
                        <div className="p-2.5">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[9px] font-black uppercase tracking-wider bg-primary text-slate-950 px-1.5 py-0.5 rounded">
                              {msg.venue_snapshot.category || 'Mekan'}
                            </span>
                            <ExternalLink
                              size={12}
                              className={isMine ? 'text-white/60' : 'text-slate-400'}
                            />
                          </div>
                          <p className="font-black text-sm leading-tight mb-1">
                            {msg.venue_snapshot.name}
                          </p>
                          <div className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-500">
                            <Sparkles size={10} />
                            <span>{msg.venue_snapshot.discount_label}</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words font-medium">
                        {msg.content}
                      </p>
                    )}

                    {/* Timestamp + Read Ticks */}
                    <div
                      className={`flex items-center justify-end gap-1 mt-1 text-[10px] font-bold ${
                        isMine ? 'text-slate-400' : 'text-slate-400'
                      }`}
                    >
                      <span>{formatClock(msg.created_at)}</span>
                      {isMine &&
                        (isReadByOther ? (
                          <CheckCheck size={13} className="text-primary" />
                        ) : (
                          <Check size={13} className="text-slate-400" />
                        ))}
                    </div>

                    {/* Quick Message Action Popover */}
                    {activeMessageMenu === msg.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute top-full mt-1 z-40 bg-white text-slate-800 rounded-xl shadow-xl border border-slate-100 py-1 flex items-center gap-1 px-1.5 ${
                          isMine ? 'right-0' : 'left-0'
                        }`}
                      >
                        <button
                          onClick={() => {
                            setReplyTo(msg);
                            setActiveMessageMenu(null);
                          }}
                          className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                        >
                          <Reply size={13} /> Yanıtla
                        </button>
                        {isMine ? (
                          <button
                            onClick={() => handleDeleteMessage(msg.id)}
                            className="px-2.5 py-1.5 rounded-lg hover:bg-rose-50 text-rose-600 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                          >
                            <Trash2 size={13} /> Sil
                          </button>
                        ) : (
                          <button
                            onClick={() => handleReportMessage(msg)}
                            className="px-2.5 py-1.5 rounded-lg hover:bg-rose-50 text-rose-600 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                          >
                            <Flag size={13} /> Bildir
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Reply Preview Strip */}
      {replyTo && (
        <div className="bg-white border-t border-slate-200 px-4 py-2 flex items-center justify-between gap-3 relative z-20">
          <div className="border-l-4 border-primary pl-2.5 min-w-0">
            <p className="text-[11px] font-black text-slate-900">
              {replyTo.sender_name} yanıtlanıyor
            </p>
            <p className="text-xs text-slate-500 truncate">
              {replyTo.message_type === 'image'
                ? '📷 Fotoğraf'
                : replyTo.message_type === 'venue_share'
                ? `📍 ${replyTo.venue_snapshot?.name}`
                : replyTo.content}
            </p>
          </div>
          <button
            onClick={() => setReplyTo(null)}
            className="p-1 text-slate-400 hover:text-slate-800"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Bottom Input Composer */}
      <div className="bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2.5 relative z-20">
        {/* Attachment Popover */}
        {showAttachMenu && (
          <div className="absolute bottom-16 left-3 bg-white rounded-2xl shadow-2xl border border-slate-100 p-2 flex flex-col gap-1 w-56 animate-in slide-in-from-bottom-2 duration-150">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-50 text-left transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <ImageIcon size={18} />
              </div>
              <div>
                <p className="text-xs font-black text-slate-900">Fotoğraf</p>
                <p className="text-[10px] text-slate-400 font-medium">
                  Galeri veya kamera
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={openVenuePicker}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-50 text-left transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <MapPin size={18} />
              </div>
              <div>
                <p className="text-xs font-black text-slate-900">
                  Mekan / İndirim Paylaş
                </p>
                <p className="text-[10px] text-slate-400 font-medium">
                  "Buraya gidelim mi?"
                </p>
              </div>
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleImagePick}
        />

        <form onSubmit={handleSendText} className="flex items-center gap-2">
          <button
            type="button"
            disabled={uploadingImage}
            onClick={() => setShowAttachMenu((v) => !v)}
            className="w-10 h-10 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center shrink-0 transition-colors"
            title="Ekle"
          >
            {uploadingImage ? (
              <Loader2 size={18} className="animate-spin text-slate-600" />
            ) : (
              <Plus
                size={20}
                className={`transition-transform ${
                  showAttachMenu ? 'rotate-45' : ''
                }`}
              />
            )}
          </button>

          <input
            type="text"
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder="Mesaj yaz..."
            className="flex-1 bg-slate-100 rounded-full px-4 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-primary/40 focus:bg-white border border-transparent focus:border-slate-200 transition-all"
          />

          <button
            type="submit"
            disabled={!text.trim() || sending}
            className="w-10 h-10 rounded-full bg-slate-900 text-primary flex items-center justify-center shrink-0 shadow-md hover:brightness-110 active:scale-95 transition-all disabled:opacity-40"
          >
            {sending ? (
              <Loader2 size={17} className="animate-spin" />
            ) : (
              <Send size={17} />
            )}
          </button>
        </form>
      </div>

      {/* Venue Share Picker Modal */}
      {showVenueModal && (
        <div className="fixed inset-0 z-[90] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setShowVenueModal(false)}
          />
          <div className="relative bg-white rounded-t-[2rem] max-h-[75vh] flex flex-col max-w-md w-full mx-auto shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
                <MapPin size={16} className="text-primary" /> Sohbette Mekan Paylaş
              </h3>
              <button
                onClick={() => setShowVenueModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 border-b border-slate-100">
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <Search size={15} className="text-slate-400" />
                <input
                  type="text"
                  value={venueSearch}
                  onChange={(e) => setVenueSearch(e.target.value)}
                  placeholder="Mekan adı ara..."
                  className="flex-1 bg-transparent text-sm outline-none font-medium"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {loadingVenues ? (
                <div className="py-10 flex justify-center text-slate-300">
                  <Loader2 size={28} className="animate-spin" />
                </div>
              ) : (
                filteredVenues.map((v) => {
                  const activeD = (v.discounts || []).find(
                    (d) => d.is_active !== false
                  );
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleShareVenue(v)}
                      className="w-full p-2.5 rounded-2xl border border-slate-100 hover:border-primary flex items-center gap-3 text-left transition-all"
                    >
                      <img
                        src={
                          v.image_url ||
                          'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=200&q=80'
                        }
                        alt={v.name}
                        className="w-12 h-12 rounded-xl object-cover shrink-0 bg-slate-100"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-slate-900 text-sm truncate">
                          {v.name}
                        </p>
                        <p className="text-[11px] font-bold text-emerald-600 truncate">
                          {activeD
                            ? formatDiscountShort(activeD)
                            : v.category}
                        </p>
                      </div>
                      <span className="bg-slate-900 text-white text-[10px] font-black px-2.5 py-1.5 rounded-lg shrink-0">
                        Paylaş
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Zoom */}
      {zoomImage && (
        <div
          onClick={() => setZoomImage(null)}
          className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-4"
        >
          <button
            onClick={() => setZoomImage(null)}
            className="absolute top-5 right-5 w-10 h-10 bg-white/10 text-white rounded-full flex items-center justify-center"
          >
            <X size={20} />
          </button>
          <img
            src={zoomImage}
            alt="Büyütülmüş görsel"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};

export default ChatRoom;
