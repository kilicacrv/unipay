import React, { useEffect, useState } from 'react';
import { Tag, MapPin, User, Compass, MessageCircle } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';

const StudentBottomNav = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname;
  const [hasUnreadChat, setHasUnreadChat] = useState(false);

  useEffect(() => {
    let active = true;
    const checkUnread = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || !active) return;

        const { data: parts, error } = await supabase
          .from('chat_participants')
          .select('room_id, last_read_at, status, chat_rooms(last_message_at, type)')
          .eq('user_id', user.id)
          .in('status', ['accepted', 'pending']);

        if (error || !parts || !active) return;

        const unread = parts.some((p) => {
          if (p.status === 'pending') return true;
          const lastMsg = p.chat_rooms?.last_message_at;
          if (!lastMsg || !p.last_read_at) return false;
          return new Date(lastMsg) > new Date(p.last_read_at);
        });
        setHasUnreadChat(unread);
      } catch (_) {}
    };

    checkUnread();
    return () => {
      active = false;
    };
  }, [path]);

  const getNavClass = (matchPath) => {
    const isActive =
      path === matchPath ||
      (matchPath === '/dashboard/explore' && path === '/mekanlar') ||
      (matchPath !== '/dashboard' && path.startsWith(matchPath));
    if (isActive) {
      return "relative flex flex-col items-center justify-center w-14 h-12 rounded-2xl bg-slate-900 text-white cursor-pointer transition-transform active:scale-95 shadow-md";
    }
    return "relative flex flex-col items-center justify-center w-14 h-12 rounded-2xl text-slate-400 hover:bg-slate-50 hover:text-slate-900 cursor-pointer transition-all active:scale-95";
  };

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-sm bg-white/90 backdrop-blur-xl border border-slate-100 p-2 flex justify-between items-center z-40 rounded-[2rem] shadow-2xl">
      <div onClick={() => navigate('/dashboard')} className={getNavClass('/dashboard')}>
        <Tag size={18} strokeWidth={2.5} />
        <span className="text-[8px] font-black uppercase tracking-tighter mt-0.5">Fırsatlar</span>
      </div>
      <div onClick={() => navigate('/dashboard/kesfet')} className={getNavClass('/dashboard/kesfet')}>
        <Compass size={18} strokeWidth={2.5} />
        <span className="text-[8px] font-black uppercase tracking-tighter mt-0.5">Keşfet</span>
      </div>
      <div onClick={() => navigate('/dashboard/sohbet')} className={getNavClass('/dashboard/sohbet')}>
        <MessageCircle size={18} strokeWidth={2.5} />
        <span className="text-[8px] font-black uppercase tracking-tighter mt-0.5">Sohbet</span>
        {hasUnreadChat && !path.startsWith('/dashboard/sohbet') && (
          <span className="absolute top-1.5 right-2.5 w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white" />
        )}
      </div>
      <div onClick={() => navigate('/dashboard/explore')} className={getNavClass('/dashboard/explore')}>
        <MapPin size={18} strokeWidth={2.5} />
        <span className="text-[8px] font-black uppercase tracking-tighter mt-0.5">Mekanlar</span>
      </div>
      <div onClick={() => navigate('/dashboard/profile')} className={getNavClass('/dashboard/profile')}>
        <User size={18} strokeWidth={2.5} />
        <span className="text-[8px] font-black uppercase tracking-tighter mt-0.5">Profil</span>
      </div>
    </div>
  );
};

export default StudentBottomNav;
