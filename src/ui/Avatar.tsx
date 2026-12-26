import React, { useRef, useState } from 'react';
import { Check, Upload, User, X } from 'lucide-react';
import helmet from '../assets/helmet.webp';

export interface AvatarPreset {
  id: string;
  label: string;
  bg: string;
  visor: string;
  stripe: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: 'preset:0', label: 'Obsidian Pro', bg: '#111622', visor: '#1fd1c5', stripe: '#f59e0b' },
  { id: 'preset:1', label: 'Crimson Apex', bg: '#991b1b', visor: '#0f172a', stripe: '#ffffff' },
  { id: 'preset:2', label: 'Cobalt Volt', bg: '#1d4ed8', visor: '#090d16', stripe: '#fde047' },
  { id: 'preset:3', label: 'Papaya Sprint', bg: '#ea580c', visor: '#0f172a', stripe: '#38bdf8' },
  { id: 'preset:4', label: 'Emerald GT', bg: '#065f46', visor: '#090d16', stripe: '#bef264' },
  { id: 'preset:5', label: 'Silver Arrow', bg: '#475569', visor: '#090d16', stripe: '#2dd4bf' },
  { id: 'preset:6', label: 'Royal Violet', bg: '#5b21b6', visor: '#090d16', stripe: '#f472b6' },
  { id: 'preset:7', label: 'Gold Champion', bg: '#92400e', visor: '#090d16', stripe: '#fde68a' },
];

export function findPreset(avatar?: string): AvatarPreset | null {
  if (!avatar || !avatar.startsWith('preset:')) return null;
  return AVATAR_PRESETS.find(p => p.id === avatar) ?? AVATAR_PRESETS[0];
}

/** Renders either a preset F1 driver helmet emblem or an uploaded player image. */
export const AvatarBadge: React.FC<{ avatar?: string; name?: string; size?: number; className?: string }> = ({
  avatar,
  name,
  size = 40,
  className = '',
}) => {
  const preset = findPreset(avatar);
  if (avatar?.startsWith('data:image/') || avatar === 'preset:0') {
    return (
      <img
        src={avatar === 'preset:0' ? helmet : avatar}
        alt={name || 'Driver'}
        style={{ width: size, height: size }}
        className={`shrink-0 rounded-full border border-white/25 object-cover ${className}`}
      />
    );
  }
  const p = preset ?? AVATAR_PRESETS[0];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={`shrink-0 rounded-full border border-white/20 ${className}`}
      aria-label={name || p.label}
    >
      <rect width="64" height="64" rx="32" fill="#090c14" />
      {/* Racing helmet silhouette */}
      <path
        d="M14 38 C14 21, 25 13, 35 13 C46 13, 52 21, 52 33 L52 42 C52 46, 48 49, 43 49 L22 49 C17 49, 14 44, 14 38 Z"
        fill={p.bg}
        stroke={p.stripe}
        strokeWidth="2.2"
      />
      {/* Top racing stripe */}
      <path d="M27 14.5 L34 13.5 L31 26 L24 26 Z" fill={p.stripe} />
      {/* Visor */}
      <path d="M25 27 L51 27 L51 36 L28 37 C25 37, 23 34, 25 27 Z" fill={p.visor} stroke="#ffffff" strokeWidth="1" strokeOpacity="0.35" />
      {/* Chin bar accent */}
      <path d="M22 44 L47 44" stroke={p.stripe} strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
};

/** Compresses any uploaded image into a compact 96x96 square JPEG so storage & sync stay fast. */
export function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const S = 96;
        const c = document.createElement('canvas');
        c.width = S;
        c.height = S;
        const g = c.getContext('2d')!;
        const min = Math.min(img.width, img.height);
        const sx = (img.width - min) / 2;
        const sy = (img.height - min) / 2;
        g.drawImage(img, sx, sy, min, min, 0, 0, S, S);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface ProfileModalProps {
  name: string;
  avatar: string;
  onSave: (name: string, avatar: string) => void;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({ name, avatar, onSave, onClose }) => {
  const [draftName, setDraftName] = useState(name);
  const [draftAvatar, setDraftAvatar] = useState(avatar || 'preset:0');
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setErr('');
    try {
      const url = await compressAvatarFile(f);
      setDraftAvatar(url);
    } catch (ex) {
      setErr((ex as Error).message);
    }
  };

  return (
    <div className="nv-fadein pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4">
      <div className="nv-panel w-full max-w-md rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <User size={17} className="text-amber-300" />
            <span className="nv-title text-base text-white">Driver Profile</span>
          </div>
          <button onClick={onClose} className="nv-btn rounded-lg p-1.5 text-slate-300">
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-4 rounded-xl border border-white/10 bg-black/35 p-3">
          <AvatarBadge avatar={draftAvatar} name={draftName} size={60} />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-[0.22em] text-slate-400">Profile Name</div>
            <input
              value={draftName}
              maxLength={14}
              placeholder="Enter driver name"
              onChange={e => setDraftName(e.target.value)}
              className="nv-input mt-1 w-full rounded-lg px-3 py-2 text-sm font-semibold text-white"
            />
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs uppercase tracking-[0.22em] text-slate-400">Choose Helmet or Upload</span>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="nv-btn rounded-lg px-2.5 py-1.5 text-[11px] text-amber-200"
          >
            <Upload size={13} /> Upload Photo
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
        </div>

        {err && <div className="mt-2 text-xs text-red-400">{err}</div>}

        <div className="mt-2.5 grid grid-cols-4 gap-2.5">
          {AVATAR_PRESETS.map(p => {
            const active = draftAvatar === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setDraftAvatar(p.id)}
                className={`relative flex flex-col items-center gap-1 rounded-xl border p-2 transition ${
                  active ? 'border-amber-300 bg-amber-300/10' : 'border-white/10 bg-black/25 hover:border-white/25'
                }`}
              >
                <AvatarBadge avatar={p.id} size={42} />
                <span className="truncate text-[10px] text-slate-300">{p.label.split(' ')[0]}</span>
                {active && <Check size={12} className="absolute right-1.5 top-1.5 text-amber-300" />}
              </button>
            );
          })}
        </div>

        <div className="mt-5 flex gap-2">
          <button onClick={onClose} className="nv-btn flex-1 rounded-xl py-2.5 text-xs text-slate-300">
            Cancel
          </button>
          <button
            onClick={() => {
              onSave(draftName.trim() || 'Racer 01', draftAvatar);
              onClose();
            }}
            className="nv-btn nv-btn-primary flex-1 rounded-xl py-2.5 text-xs"
          >
            <Check size={15} /> Save Profile
          </button>
        </div>
      </div>
    </div>
  );
};
