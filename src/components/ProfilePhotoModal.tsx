'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, Trash2, Upload, X, Check } from 'lucide-react';
import UserAvatar from './UserAvatar';

interface ProfilePhotoModalProps {
  open: boolean;
  onClose: () => void;
  user: {
    id?: string | number;
    name?: string;
    email?: string;
    initials?: string;
    has_avatar?: boolean;
    avatar_updated_at?: string | number | null;
  } | null;
  lang: 'en' | 'fr';
  onAvatarUpdated: (payload: { has_avatar: boolean; avatar_updated_at: number | null }) => void;
}

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export default function ProfilePhotoModal({
  open,
  onClose,
  user,
  lang,
  onAvatarUpdated,
}: ProfilePhotoModalProps) {
  const isEn = lang === 'en';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(null);
      setPreviewUrl(null);
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || !user) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError(
        isEn
          ? 'Unsupported format. Please choose a JPEG, PNG, or WebP image.'
          : 'Format non pris en charge. Choisissez une image JPEG, PNG ou WebP.'
      );
      return;
    }

    if (file.size > MAX_BYTES) {
      setError(
        isEn
          ? 'File is too large. Maximum allowed size is 5 MB.'
          : 'Fichier trop volumineux. La taille maximale autorisée est de 5 Mo.'
      );
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSave = async () => {
    if (!selectedFile) return;
    setSaving(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      const res = await fetch('/api/profile/avatar', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || (isEn ? 'Failed to upload profile photo.' : 'Échec du téléchargement de la photo.'));
        setSaving(false);
        return;
      }
      onAvatarUpdated({
        has_avatar: true,
        avatar_updated_at: data.avatar_updated_at || Date.now(),
      });
      onClose();
    } catch {
      setError(isEn ? 'Network error while uploading photo.' : 'Erreur réseau lors du téléchargement.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    setError(null);
    try {
      const res = await fetch('/api/profile/avatar', {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || (isEn ? 'Failed to remove profile photo.' : 'Échec de la suppression de la photo.'));
        setRemoving(false);
        return;
      }
      onAvatarUpdated({
        has_avatar: false,
        avatar_updated_at: data.avatar_updated_at || Date.now(),
      });
      onClose();
    } catch {
      setError(isEn ? 'Network error while removing photo.' : 'Erreur réseau lors de la suppression.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#e6eef6] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#eef3f8] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#0c685a]" />
            <h3 className="text-sm font-extrabold text-[#092342]">
              {isEn ? 'Edit Profile Photo' : 'Modifier la photo de profil'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 flex flex-col items-center gap-5">
          <div className="relative">
            <UserAvatar
              userId={user.id}
              name={user.name}
              initials={user.initials}
              hasAvatar={Boolean(user.has_avatar)}
              avatarVersion={user.avatar_updated_at}
              previewUrl={previewUrl}
              size="xl"
              ringClassName="ring-4 ring-[#eefaf6] shadow-md"
            />
          </div>

          <div className="text-center">
            <div className="text-sm font-extrabold text-[#092342]">{user.name || user.email}</div>
            <div className="text-xs text-slate-500 mt-0.5">
              {isEn ? 'JPEG, PNG or WebP • Max 5 MB' : 'JPEG, PNG ou WebP • 5 Mo maximum'}
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex flex-wrap items-center justify-center gap-2.5 w-full">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={saving || removing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#ccece2] bg-[#eefaf6] hover:bg-[#ddf5ec] text-[#0c685a] text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {user.has_avatar || selectedFile
                  ? isEn ? 'Change Photo' : 'Changer la photo'
                  : isEn ? 'Upload Photo' : 'Télécharger une photo'}
              </span>
            </button>

            {user.has_avatar && !selectedFile && (
              <button
                type="button"
                onClick={handleRemove}
                disabled={saving || removing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{removing ? (isEn ? 'Removing...' : 'Suppression...') : isEn ? 'Remove Photo' : 'Supprimer'}</span>
              </button>
            )}
          </div>

          {error && (
            <div className="w-full rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#f8fbff] border-t border-[#eef3f8] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving || removing}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-bold transition cursor-pointer"
          >
            {isEn ? 'Cancel' : 'Annuler'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!selectedFile || saving || removing}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#092342] hover:bg-[#12365a] text-white text-xs font-extrabold transition cursor-pointer disabled:opacity-40"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? (isEn ? 'Saving...' : 'Enregistrement...') : isEn ? 'Save Photo' : 'Enregistrer'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
