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
  Hash,
  CalendarClock,
  BarChart3,
  Users,
  Zap,
  Clock,
  Copy,
  KeyRound,
  Coffee
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatDiscountShort, pickPrimaryDiscount } from '../../lib/discountFormat';

const QUICK_REACTIONS = ['🔥', '😂', '❤️', '☕', '👀', '👏'];
const QUICK_TIMES = ['Şimdi', '30 dk sonra', '16:30', '18:00', '20:00'];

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

const getReplyPreviewText = (msg) => {
  if (!msg) return '';
  if (msg.message_type === 'image') return '📷 Fotoğraf';
  if (msg.message_type === 'venue_share') return `📍 ${msg.venue_snapshot?.name || 'Mekan'}`;
  if (msg.message_type === 'meetup') return `☕ Buluşma: ${msg.metadata?.venue_name || msg.metadata?.title || 'Plan'}`;
  if (msg.message_type === 'poll') return `📊 Anket: ${msg.metadata?.question || ''}`;
  if (msg.message_type === 'flash_deal') return `🚨 Flaş Fırsat: ${msg.metadata?.venue_name || ''}`;
  return (msg.content || '').slice(0, 90);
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
  const [copiedCode, setCopiedCode] = useState(false);

  // Shared Venues Cache
  const [venues, setVenues] = useState([]);
  const [loadingVenues, setLoadingVenues] = useState(false);

  // Venue Share Picker Modal
  const [showVenueModal, setShowVenueModal] = useState(false);
  const [venueSearch, setVenueSearch] = useState('');

  // Meetup / Plan Modal
  const [showMeetupModal, setShowMeetupModal] = useState(false);
  const [meetupVenue, setMeetupVenue] = useState(null);
  const [meetupCustomPlace, setMeetupCustomPlace] = useState('');
  const [meetupTime, setMeetupTime] = useState('16:30');
  const [meetupMaxPeople, setMeetupMaxPeople] = useState(4);
  const [meetupNote, setMeetupNote] = useState('');
  const [meetupVenueSearch, setMeetupVenueSearch] = useState('');

  // Poll Modal
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState([
    { id: 'opt_1', label: '', venue_id: null, discount_label: null },
    { id: 'opt_2', label: '', venue_id: null, discount_label: null }
  ]);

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

  const ensureVenuesLoaded = useCallback(async () => {
    if (venues.length > 0) return;
    setLoadingVenues(true);
    const { data } = await supabase
      .from('venues')
      .select('id, name, category, image_url, address, discounts(*)')
      .order('name', { ascending: true });
    setVenues(data || []);
    setLoadingVenues(false);
  }, [venues.length]);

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
      const {
        data: { user }
      } = await supabase.auth.getUser();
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

      markAsRead(user.id);

      // 4. Realtime mesaj dinleme (INSERT + UPDATE + DELETE)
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
            event: 'UPDATE',
            schema: 'public',
            table: 'chat_messages',
            filter: `room_id=eq.${roomId}`
          },
          (payload) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === payload.new.id ? { ...m, ...payload.new } : m))
            );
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
              content: getReplyPreviewText(replyTo)
            }
          : null,
        ...payload
      };

      const { data, error } = await supabase
        .from('chat_messages')
        .insert(insertObj)
        .select()
        .single();

      if (error) {
        if (
          error.message?.includes('message_type') ||
          error.message?.includes('metadata')
        ) {
          throw new Error(
            'Yeni sohbet kartları için Supabase üzerinde setup_chat_v2.sql dosyasını çalıştırın.'
          );
        }
        throw error;
      }

      setMessages((prev) =>
        prev.some((m) => m.id === data.id) ? prev : [...prev, data]
      );
      setReplyTo(null);
      scrollToBottom(true);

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

      const {
        data: { publicUrl }
      } = supabase.storage.from('chat-media').getPublicUrl(filePath);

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
    await ensureVenuesLoaded();
  };

  const openMeetupModal = async () => {
    setShowAttachMenu(false);
    setMeetupVenue(null);
    setMeetupCustomPlace('');
    setMeetupTime('16:30');
    setMeetupMaxPeople(4);
    setMeetupNote('');
    setMeetupVenueSearch('');
    setShowMeetupModal(true);
    await ensureVenuesLoaded();
  };

  const openPollModal = async () => {
    setShowAttachMenu(false);
    setPollQuestion('');
    setPollOptions([
      { id: 'opt_1', label: '', venue_id: null, discount_label: null },
      { id: 'opt_2', label: '', venue_id: null, discount_label: null }
    ]);
    setShowPollModal(true);
    await ensureVenuesLoaded();
  };

  const getVenuePrimaryDiscountLabel = (venue) => {
    const { primary } = pickPrimaryDiscount(venue?.discounts);
    return primary ? formatDiscountShort(primary) : 'Öğrenci Dostu Mekan';
  };

  const handleShareVenue = async (venue) => {
    const discountLabel = getVenuePrimaryDiscountLabel(venue);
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

  const handleSendMeetup = async (e) => {
    e.preventDefault();
    const placeName = meetupVenue?.name || meetupCustomPlace.trim();
    if (!placeName || !meetupTime.trim()) return;

    const discountLabel = meetupVenue
      ? getVenuePrimaryDiscountLabel(meetupVenue)
      : null;

    setShowMeetupModal(false);
    await sendMessagePayload({
      content: `${placeName} buluşması (${meetupTime})`,
      message_type: 'meetup',
      venue_id: meetupVenue ? String(meetupVenue.id) : null,
      metadata: {
        venue_id: meetupVenue?.id || null,
        venue_name: placeName,
        venue_image: meetupVenue?.image_url || null,
        venue_category: meetupVenue?.category || 'Buluşma',
        discount_label: discountLabel,
        time_label: meetupTime.trim(),
        max_people: Number(meetupMaxPeople) || 0,
        note: meetupNote.trim() || 'Katılmak isteyenler aşağıdan işaretlesin!',
        attendees: [{ id: currentUser.id, name: myName }]
      }
    });
  };

  const handleSendPoll = async (e) => {
    e.preventDefault();
    const q = pollQuestion.trim();
    const validOpts = pollOptions
      .map((o, i) => ({
        id: o.id || `opt_${i + 1}`,
        label: o.label.trim(),
        venue_id: o.venue_id || null,
        discount_label: o.discount_label || null,
        votes: []
      }))
      .filter((o) => o.label.length > 0);

    if (!q || validOpts.length < 2) {
      alert('Lütfen bir soru ve en az 2 seçenek girin.');
      return;
    }

    setShowPollModal(false);
    await sendMessagePayload({
      content: q,
      message_type: 'poll',
      metadata: {
        question: q,
        options: validOpts
      }
    });
  };

  // Emoji Tepkisi Ekle/Kaldır
  const handleToggleReaction = async (msgId, emoji) => {
    setActiveMessageMenu(null);
    if (!currentUser) return;
    try {
      const { data: updatedReactions, error } = await supabase.rpc(
        'toggle_message_reaction',
        { p_message_id: msgId, p_emoji: emoji }
      );
      if (error) {
        if (error.message?.includes('toggle_message_reaction')) {
          throw new Error('Tepkiler için setup_chat_v2.sql dosyasını çalıştırın.');
        }
        throw error;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, reactions: updatedReactions } : m
        )
      );
    } catch (err) {
      alert(err.message);
    }
  };

  // Buluşmaya Katıl / Ayrıl ("Ben de Geliyorum")
  const handleToggleMeetupRsvp = async (msgId) => {
    if (!currentUser) return;
    try {
      const { data: updatedMeta, error } = await supabase.rpc(
        'toggle_meetup_rsvp',
        { p_message_id: msgId, p_user_name: myName }
      );
      if (error) throw error;
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, metadata: updatedMeta } : m))
      );
    } catch (err) {
      alert(err.message);
    }
  };

  // Ankete Oy Ver
  const handleVotePoll = async (msgId, optionId) => {
    if (!currentUser) return;
    try {
      const { data: updatedMeta, error } = await supabase.rpc('vote_chat_poll', {
        p_message_id: msgId,
        p_option_id: optionId
      });
      if (error) throw error;
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, metadata: updatedMeta } : m))
      );
    } catch (err) {
      alert(err.message);
    }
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
    if (
      !window.confirm(
        `${otherUser.full_name} kullanıcısını engellemek ve bu isteği reddetmek istiyor musunuz?`
      )
    )
      return;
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

  const copyGroupInviteCode = () => {
    if (!room?.invite_code) return;
    const shareText = `Kampüs Pay "${room.name}" grubuna katıl!\nGrup Kodu: ${room.invite_code}\nLink: ${window.location.origin}/dashboard/sohbet?join=${room.invite_code}`;
    navigator.clipboard?.writeText(shareText).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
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

  const filteredMeetupVenues = venues.filter(
    (v) =>
      !meetupVenueSearch ||
      (v.name || '').toLowerCase().includes(meetupVenueSearch.toLowerCase()) ||
      (v.category || '').toLowerCase().includes(meetupVenueSearch.toLowerCase())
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

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Group Invite Code Quick Copy */}
          {room?.type === 'group' && room?.invite_code && (
            <button
              type="button"
              onClick={copyGroupInviteCode}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[10px] font-black font-mono text-primary flex items-center gap-1 transition-colors"
              title="Grup davet kodunu kopyala"
            >
              {copiedCode ? <Check size={12} /> : <KeyRound size={12} />}
              {copiedCode ? 'Kopyalandı' : room.invite_code}
            </button>
          )}

          <div className="relative">
            <button
              onClick={() => setShowRoomMenu((v) => !v)}
              className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center"
            >
              <MoreVertical size={18} />
            </button>
            {showRoomMenu && (
              <div className="absolute right-0 top-11 w-52 bg-white text-slate-900 rounded-2xl shadow-xl border border-slate-100 py-1.5 z-50">
                {room?.type === 'group' && room?.invite_code && (
                  <button
                    onClick={() => {
                      setShowRoomMenu(false);
                      copyGroupInviteCode();
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-800 hover:bg-slate-50 flex items-center gap-2"
                  >
                    <Copy size={14} className="text-amber-600" /> Davet Kodu: {room.invite_code}
                  </button>
                )}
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
        className="flex-1 overflow-y-auto px-3 py-4 space-y-2.5 relative z-10"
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
            <div className="bg-white/95 backdrop-blur-sm border border-slate-200/80 rounded-3xl px-6 py-5 shadow-sm max-w-xs">
              <p className="text-2xl mb-2">{room?.icon || '👋'}</p>
              <p className="text-sm font-black text-slate-800 mb-1">
                Sohbeti Başlat!
              </p>
              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                {room?.description ||
                  'İlk mesajı yazabilir veya + butonundan buluşma planlayabilir, mekanlı anket açabilirsin!'}
              </p>
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isFlashBot = msg.message_type === 'flash_deal';
            const isMine = !isFlashBot && msg.sender_id === currentUser?.id;
            const prevMsg = messages[idx - 1];
            const showDateSep =
              !prevMsg ||
              new Date(prevMsg.created_at).toDateString() !==
                new Date(msg.created_at).toDateString();
            const showSenderName =
              !isMine &&
              !isFlashBot &&
              room?.type !== 'direct' &&
              (!prevMsg || prevMsg.sender_id !== msg.sender_id || showDateSep);

            const isReadByOther =
              isMine &&
              room?.type === 'direct' &&
              otherLastReadAt &&
              new Date(otherLastReadAt) >= new Date(msg.created_at);

            const reactionEntries = Object.entries(msg.reactions || {}).filter(
              ([, users]) => Array.isArray(users) && users.length > 0
            );

            // ── FLASH DEAL BOT BANNER MESSAGE ──
            if (isFlashBot) {
              const md = msg.metadata || {};
              const expiresStr = md.expires_at
                ? new Date(md.expires_at).toLocaleTimeString('tr-TR', {
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : null;
              return (
                <React.Fragment key={msg.id}>
                  {showDateSep && (
                    <div className="flex justify-center my-3">
                      <span className="bg-white/90 text-slate-500 text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full shadow-sm border border-slate-200/60">
                        {getDayLabel(msg.created_at)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-center my-2">
                    <div className="w-full max-w-sm bg-gradient-to-br from-rose-600 via-rose-500 to-orange-500 text-white rounded-3xl p-4 shadow-xl border border-white/20">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="inline-flex items-center gap-1 bg-white/20 backdrop-blur-md text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full">
                          <Zap size={11} className="fill-white" /> Flaş Fırsat Alarmı
                        </span>
                        {expiresStr && (
                          <span className="text-[10px] font-black flex items-center gap-1 opacity-90">
                            <Clock size={10} /> Bitiş {expiresStr}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md rounded-2xl p-3 mb-3">
                        {md.venue_image && (
                          <img
                            src={md.venue_image}
                            alt={md.venue_name}
                            className="w-14 h-14 rounded-xl bg-white p-0.5 object-contain shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-white/85 truncate">
                            {md.venue_name}
                          </p>
                          <p className="text-sm font-black leading-tight">
                            {md.title}
                          </p>
                        </div>
                        <div className="bg-white text-rose-600 px-3 py-2 rounded-2xl text-center shrink-0 shadow-sm">
                          <p className="text-xl font-black leading-none">%{md.rate}</p>
                          <p className="text-[8px] font-black uppercase">İNDİRİM</p>
                        </div>
                      </div>

                      {md.venue_id && (
                        <button
                          type="button"
                          onClick={() => navigate(`/mekan/${md.venue_id}`)}
                          className="w-full bg-white text-slate-900 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 hover:bg-amber-50 transition-colors shadow-sm"
                        >
                          Fırsatı İncele <ExternalLink size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </React.Fragment>
              );
            }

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
                  className={`flex flex-col ${
                    isMine ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveMessageMenu(
                        activeMessageMenu === msg.id ? null : msg.id
                      );
                    }}
                    className={`relative max-w-[85%] sm:max-w-[76%] rounded-2xl px-3.5 py-2.5 shadow-sm cursor-pointer transition-all ${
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
                              `${msg.sender_name} adlı öğrenciye özel mesaj isteği gönderilsin mi?`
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

                    {/* ── MESSAGE BODY BY TYPE ── */}
                    {msg.message_type === 'image' && msg.media_url ? (
                      <div className="rounded-xl overflow-hidden bg-white mb-1">
                        <img
                          src={msg.media_url}
                          alt="Paylaşılan görsel"
                          onClick={(e) => {
                            e.stopPropagation();
                            setZoomImage(msg.media_url);
                          }}
                          className="w-full h-auto max-h-72 object-contain mx-auto block"
                        />
                      </div>
                    ) : msg.message_type === 'venue_share' &&
                      msg.venue_snapshot ? (
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/mekan/${msg.venue_id}`);
                        }}
                        className={`rounded-2xl overflow-hidden border my-1 min-w-[220px] ${
                          isMine
                            ? 'bg-white/10 border-white/15'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        {msg.venue_snapshot.image_url && (
                          <div className="w-full bg-white border-b border-slate-100">
                            <img
                              src={msg.venue_snapshot.image_url}
                              alt={msg.venue_snapshot.name}
                              className="w-full h-auto max-h-40 object-contain mx-auto block"
                            />
                          </div>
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
                    ) : msg.message_type === 'meetup' ? (
                      (() => {
                        const md = msg.metadata || {};
                        const attendees = Array.isArray(md.attendees) ? md.attendees : [];
                        const maxPpl = Number(md.max_people) || 0;
                        const isJoined = attendees.some((a) => a.id === currentUser?.id);
                        const isFull = maxPpl > 0 && attendees.length >= maxPpl && !isJoined;

                        return (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`rounded-2xl overflow-hidden border my-1 min-w-[240px] max-w-[300px] ${
                              isMine
                                ? 'bg-slate-800 border-white/10 text-white'
                                : 'bg-slate-50 border-slate-200 text-slate-900'
                            }`}
                          >
                            {md.venue_image && (
                              <div className="w-full bg-white border-b border-slate-100">
                                <img
                                  src={md.venue_image}
                                  alt={md.venue_name}
                                  className="w-full h-auto max-h-36 object-contain mx-auto block"
                                />
                              </div>
                            )}
                            <div className="p-3 space-y-2.5">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="inline-flex items-center gap-1 bg-primary text-slate-950 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md">
                                  <Coffee size={10} /> Buluşma Planı
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-md ${
                                    isMine
                                      ? 'bg-white/10 text-primary'
                                      : 'bg-slate-900 text-primary'
                                  }`}
                                >
                                  <Clock size={10} /> {md.time_label || 'Bugün'}
                                </span>
                              </div>

                              <div>
                                <p className="font-black text-sm leading-tight">
                                  {md.venue_name}
                                </p>
                                {md.discount_label && (
                                  <p className="text-[10px] font-black text-emerald-500 mt-0.5 flex items-center gap-1">
                                    <Sparkles size={10} /> {md.discount_label}
                                  </p>
                                )}
                                {md.note && (
                                  <p
                                    className={`text-xs font-medium mt-1.5 leading-snug ${
                                      isMine ? 'text-slate-300' : 'text-slate-600'
                                    }`}
                                  >
                                    {md.note}
                                  </p>
                                )}
                              </div>

                              {/* Attendees strip */}
                              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/20">
                                <div className="flex items-center gap-1 flex-wrap">
                                  <Users size={12} className="text-amber-500 shrink-0" />
                                  <span className="text-[11px] font-black">
                                    {attendees.length}
                                    {maxPpl > 0 ? ` / ${maxPpl}` : ''} kişi
                                  </span>
                                  {attendees.length > 0 && (
                                    <span
                                      className={`text-[10px] truncate max-w-[140px] ${
                                        isMine ? 'text-slate-400' : 'text-slate-500'
                                      }`}
                                    >
                                      ({attendees.map((a) => a.name.split(' ')[0]).join(', ')})
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex gap-1.5 pt-1">
                                <button
                                  type="button"
                                  disabled={isFull}
                                  onClick={() => handleToggleMeetupRsvp(msg.id)}
                                  className={`flex-1 py-2 px-3 rounded-xl text-[11px] font-black transition-all active:scale-95 disabled:opacity-50 ${
                                    isJoined
                                      ? 'bg-emerald-500 text-white shadow-sm'
                                      : 'bg-primary text-slate-950 hover:brightness-95 shadow-sm'
                                  }`}
                                >
                                  {isJoined
                                    ? 'Katılıyorsun ✓'
                                    : isFull
                                    ? 'Kontenjan Dolu'
                                    : 'Ben de Geliyorum 🙋‍♂️'}
                                </button>
                                {md.venue_id && (
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/mekan/${md.venue_id}`)}
                                    className={`px-2.5 py-2 rounded-xl text-[10px] font-black flex items-center justify-center ${
                                      isMine
                                        ? 'bg-white/10 text-white hover:bg-white/20'
                                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                                    }`}
                                    title="Mekana Git"
                                  >
                                    <ExternalLink size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })()
                    ) : msg.message_type === 'poll' ? (
                      (() => {
                        const md = msg.metadata || {};
                        const opts = Array.isArray(md.options) ? md.options : [];
                        const totalVotes = opts.reduce(
                          (sum, o) => sum + (Array.isArray(o.votes) ? o.votes.length : 0),
                          0
                        );

                        return (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="min-w-[235px] max-w-[300px] my-0.5 space-y-2"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 bg-primary text-slate-950 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md">
                                <BarChart3 size={10} /> Kampüs Anketi
                              </span>
                              <span className="text-[10px] font-bold opacity-60">
                                {totalVotes} oy
                              </span>
                            </div>

                            <p className="font-black text-sm leading-snug">
                              {md.question || msg.content}
                            </p>

                            <div className="space-y-1.5">
                              {opts.map((opt) => {
                                const votes = Array.isArray(opt.votes) ? opt.votes : [];
                                const voted = votes.includes(currentUser?.id);
                                const pct =
                                  totalVotes > 0
                                    ? Math.round((votes.length / totalVotes) * 100)
                                    : 0;

                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => handleVotePoll(msg.id, opt.id)}
                                    className={`w-full relative overflow-hidden rounded-xl border p-2.5 text-left transition-all active:scale-[0.99] ${
                                      voted
                                        ? 'border-primary ring-1 ring-primary/40'
                                        : isMine
                                        ? 'border-white/15 bg-white/5 hover:bg-white/10'
                                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                                    }`}
                                  >
                                    {/* Progress fill */}
                                    <div
                                      className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                                        voted
                                          ? 'bg-primary/25'
                                          : isMine
                                          ? 'bg-white/10'
                                          : 'bg-slate-200/70'
                                      }`}
                                      style={{ width: `${pct}%` }}
                                    />
                                    <div className="relative z-10 flex items-center justify-between gap-2">
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs font-bold leading-tight truncate flex items-center gap-1">
                                          {voted && (
                                            <Check
                                              size={12}
                                              className="text-emerald-500 shrink-0"
                                              strokeWidth={3}
                                            />
                                          )}
                                          <span className="truncate">{opt.label}</span>
                                        </p>
                                        {opt.discount_label && (
                                          <span className="text-[9px] font-black text-emerald-500 inline-block mt-0.5">
                                            ✨ {opt.discount_label}
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-[11px] font-black shrink-0">
                                        %{pct}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words font-medium">
                        {msg.content}
                      </p>
                    )}

                    {/* Timestamp + Read Ticks */}
                    <div className="flex items-center justify-end gap-1 mt-1 text-[10px] font-bold text-slate-400">
                      <span>{formatClock(msg.created_at)}</span>
                      {isMine &&
                        (isReadByOther ? (
                          <CheckCheck size={13} className="text-primary" />
                        ) : (
                          <Check size={13} className="text-slate-400" />
                        ))}
                    </div>

                    {/* Quick Message Action & Reaction Popover */}
                    {activeMessageMenu === msg.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute top-full mt-1.5 z-40 bg-white text-slate-800 rounded-2xl shadow-2xl border border-slate-200/80 p-2 space-y-1.5 min-w-[215px] ${
                          isMine ? 'right-0' : 'left-0'
                        }`}
                      >
                        {/* Emoji Reaction Bar */}
                        <div className="flex items-center justify-between gap-1 pb-1.5 border-b border-slate-100">
                          {QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleToggleReaction(msg.id, emoji)}
                              className="w-8 h-8 rounded-xl hover:bg-slate-100 active:scale-125 transition-all text-base flex items-center justify-center"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>

                        {/* Actions Row */}
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setReplyTo(msg);
                              setActiveMessageMenu(null);
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap"
                          >
                            <Reply size={13} /> Yanıtla
                          </button>
                          {isMine ? (
                            <button
                              onClick={() => handleDeleteMessage(msg.id)}
                              className="flex-1 px-2.5 py-1.5 rounded-lg hover:bg-rose-50 text-rose-600 text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap"
                            >
                              <Trash2 size={13} /> Sil
                            </button>
                          ) : (
                            <button
                              onClick={() => handleReportMessage(msg)}
                              className="flex-1 px-2.5 py-1.5 rounded-lg hover:bg-rose-50 text-rose-600 text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap"
                            >
                              <Flag size={13} /> Bildir
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Rendered Emoji Reaction Pills */}
                  {reactionEntries.length > 0 && (
                    <div
                      className={`flex flex-wrap gap-1 mt-1 px-1 ${
                        isMine ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {reactionEntries.map(([emoji, users]) => {
                        const iReacted = users.includes(currentUser?.id);
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleReaction(msg.id, emoji);
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black border shadow-xs transition-all active:scale-95 ${
                              iReacted
                                ? 'bg-slate-900 text-primary border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <span>{emoji}</span>
                            <span>{users.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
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
              {getReplyPreviewText(replyTo)}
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
          <div className="absolute bottom-16 left-3 bg-white rounded-2xl shadow-2xl border border-slate-100 p-2 flex flex-col gap-1 w-64 animate-in slide-in-from-bottom-2 duration-150">
            <button
              type="button"
              onClick={openMeetupModal}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-amber-50/70 text-left transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <CalendarClock size={18} />
              </div>
              <div>
                <p className="text-xs font-black text-slate-900">
                  Buluşma / Plan Kartı
                </p>
                <p className="text-[10px] text-slate-400 font-medium">
                  "Ben de geliyorum" butonlu
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={openPollModal}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-indigo-50/70 text-left transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                <BarChart3 size={18} />
              </div>
              <div>
                <p className="text-xs font-black text-slate-900">
                  Mekanlı Hızlı Anket
                </p>
                <p className="text-[10px] text-slate-400 font-medium">
                  "Akşam nereye gidelim?"
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={openVenuePicker}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-emerald-50/70 text-left transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <MapPin size={18} />
              </div>
              <div>
                <p className="text-xs font-black text-slate-900">
                  Mekan / İndirim Paylaş
                </p>
                <p className="text-[10px] text-slate-400 font-medium">
                  Anlaşmalı mekan kartı at
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-blue-50/70 text-left transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <ImageIcon size={18} />
              </div>
              <div>
                <p className="text-xs font-black text-slate-900">Fotoğraf</p>
                <p className="text-[10px] text-slate-400 font-medium">
                  Galeri veya kamera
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
            title="Ekle (Buluşma, Anket, Mekan, Fotoğraf)"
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

      {/* ════════════════ MEETUP / PLAN CREATOR MODAL ════════════════ */}
      {showMeetupModal && (
        <div className="fixed inset-0 z-[90] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setShowMeetupModal(false)}
          />
          <form
            onSubmit={handleSendMeetup}
            className="relative bg-white rounded-t-[2rem] max-h-[88vh] flex flex-col max-w-md w-full mx-auto shadow-2xl overflow-hidden"
          >
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
                <CalendarClock size={17} className="text-amber-600" /> Buluşma Planı Oluştur
              </h3>
              <button
                type="button"
                onClick={() => setShowMeetupModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Venue picker or custom */}
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  1. Anlaşmalı Mekan Seç (veya aşağıya özel yer yaz)
                </label>
                {meetupVenue ? (
                  <div className="p-3 rounded-2xl border-2 border-slate-900 bg-slate-50 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {meetupVenue.image_url && (
                        <img
                          src={meetupVenue.image_url}
                          alt=""
                          className="w-11 h-11 rounded-xl bg-white p-0.5 object-contain border border-slate-200 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-black text-sm text-slate-900 truncate">
                          {meetupVenue.name}
                        </p>
                        <p className="text-[11px] font-bold text-emerald-600 truncate">
                          {getVenuePrimaryDiscountLabel(meetupVenue)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMeetupVenue(null)}
                      className="text-xs font-bold text-slate-500 hover:text-rose-600 px-2 py-1"
                    >
                      Değiştir
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                      <Search size={14} className="text-slate-400" />
                      <input
                        type="text"
                        value={meetupVenueSearch}
                        onChange={(e) => setMeetupVenueSearch(e.target.value)}
                        placeholder="Mekan ara..."
                        className="flex-1 bg-transparent text-xs outline-none font-medium"
                      />
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1.5">
                      {loadingVenues ? (
                        <div className="py-4 flex justify-center text-slate-300">
                          <Loader2 size={20} className="animate-spin" />
                        </div>
                      ) : (
                        filteredMeetupVenues.slice(0, 8).map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setMeetupVenue(v);
                              setMeetupCustomPlace('');
                            }}
                            className="w-full p-2 rounded-xl border border-slate-100 hover:border-primary flex items-center gap-2.5 text-left"
                          >
                            <img
                              src={v.image_url || 'https://via.placeholder.com/80'}
                              alt=""
                              className="w-9 h-9 rounded-lg bg-white border border-slate-100 object-contain shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {v.name}
                              </p>
                              <p className="text-[10px] font-bold text-emerald-600 truncate">
                                {getVenuePrimaryDiscountLabel(v)}
                              </p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                    <input
                      type="text"
                      value={meetupCustomPlace}
                      onChange={(e) => setMeetupCustomPlace(e.target.value)}
                      placeholder="Ya da özel mekan/yer yaz (Örn: Merkez Kütüphane)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 outline-none focus:border-slate-900"
                    />
                  </div>
                )}
              </div>

              {/* Time */}
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  2. Saat / Zaman
                </label>
                <div className="flex gap-1.5 flex-wrap mb-2">
                  {QUICK_TIMES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setMeetupTime(t)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition-all ${
                        meetupTime === t
                          ? 'bg-slate-900 text-primary border-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={meetupTime}
                  onChange={(e) => setMeetupTime(e.target.value)}
                  placeholder="Örn: Bugün 17:15"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              {/* Max People */}
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  3. Kişi Kontenjanı
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { val: 2, label: '2 Kişi' },
                    { val: 4, label: '4 Kişi' },
                    { val: 6, label: '6 Kişi' },
                    { val: 0, label: 'Sınırsız' }
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setMeetupMaxPeople(opt.val)}
                      className={`py-2 rounded-xl text-[11px] font-black border transition-all ${
                        meetupMaxPeople === opt.val
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Short Note */}
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  4. Kısa Not
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={meetupNote}
                  onChange={(e) => setMeetupNote(e.target.value)}
                  placeholder="Örn: Ders çıkışı kahve & sohbet, vize çalışması..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 bg-white">
              <button
                type="submit"
                disabled={(!meetupVenue && !meetupCustomPlace.trim()) || !meetupTime.trim() || sending}
                className="w-full bg-slate-900 text-primary py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest disabled:opacity-50"
              >
                Buluşma Kartını Paylaş ☕
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ════════════════ POLL CREATOR MODAL ════════════════ */}
      {showPollModal && (
        <div className="fixed inset-0 z-[90] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setShowPollModal(false)}
          />
          <form
            onSubmit={handleSendPoll}
            className="relative bg-white rounded-t-[2rem] max-h-[86vh] flex flex-col max-w-md w-full mx-auto shadow-2xl overflow-hidden"
          >
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
                <BarChart3 size={17} className="text-indigo-600" /> Mekanlı Hızlı Anket
              </h3>
              <button
                type="button"
                onClick={() => setShowPollModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Anket Sorusu
                </label>
                <input
                  type="text"
                  required
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder="Örn: Akşam nereye gidelim?"
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Seçenekler (2-4)
                  </label>
                  {pollOptions.length < 4 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPollOptions((prev) => [
                          ...prev,
                          {
                            id: `opt_${Date.now()}`,
                            label: '',
                            venue_id: null,
                            discount_label: null
                          }
                        ])
                      }
                      className="text-[11px] font-black text-indigo-600 hover:underline"
                    >
                      + Seçenek Ekle
                    </button>
                  )}
                </div>

                {pollOptions.map((opt, idx) => (
                  <div key={opt.id} className="space-y-1.5 bg-slate-50 p-2.5 rounded-2xl border border-slate-200/70">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        required={idx < 2}
                        value={opt.label}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPollOptions((prev) =>
                            prev.map((o, i) =>
                              i === idx
                                ? { ...o, label: val, venue_id: null, discount_label: null }
                                : o
                            )
                          );
                        }}
                        placeholder={`${idx + 1}. seçenek veya aşağıdan mekan seç`}
                        className="flex-1 bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 outline-none focus:border-slate-900"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-slate-400 hover:text-rose-600 p-1"
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>

                    {/* Quick venue selector for this option */}
                    {venues.length > 0 && (
                      <select
                        value={opt.venue_id || ''}
                        onChange={(e) => {
                          const chosen = venues.find(
                            (v) => String(v.id) === e.target.value
                          );
                          if (!chosen) return;
                          setPollOptions((prev) =>
                            prev.map((o, i) =>
                              i === idx
                                ? {
                                    ...o,
                                    label: chosen.name,
                                    venue_id: chosen.id,
                                    discount_label: getVenuePrimaryDiscountLabel(chosen)
                                  }
                                : o
                            )
                          );
                        }}
                        className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/80 text-[11px] font-bold text-slate-600 outline-none"
                      >
                        <option value="">📍 Anlaşmalı mekandan hızlı seç (opsiyonel)...</option>
                        {venues.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} — {getVenuePrimaryDiscountLabel(v)}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 bg-white">
              <button
                type="submit"
                disabled={!pollQuestion.trim() || sending}
                className="w-full bg-slate-900 text-primary py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest disabled:opacity-50"
              >
                Anketi Başlat 📊
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ════════════════ VENUE SHARE PICKER MODAL ════════════════ */}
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
                filteredVenues.map((v) => (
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
                      className="w-12 h-12 rounded-xl object-contain bg-white border border-slate-100 p-0.5 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-slate-900 text-sm truncate">
                        {v.name}
                      </p>
                      <p className="text-[11px] font-bold text-emerald-600 truncate">
                        {getVenuePrimaryDiscountLabel(v)}
                      </p>
                    </div>
                    <span className="bg-slate-900 text-white text-[10px] font-black px-2.5 py-1.5 rounded-lg shrink-0">
                      Paylaş
                    </span>
                  </button>
                ))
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
            className="max-w-full max-h-[88vh] rounded-2xl object-contain bg-white"
          />
        </div>
      )}
    </div>
  );
};

export default ChatRoom;
