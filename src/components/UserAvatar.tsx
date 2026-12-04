'use client';

import React, { useEffect, useState } from 'react';

export interface UserAvatarProps {
  userId?: string | number | null;
  name?: string | null;
  initials?: string | null;
  hasAvatar?: boolean;
  avatarVersion?: string | number | null;
  previewUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  ringClassName?: string;
  title?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-xl',
};

export function computeInitials(name?: string | null, initials?: string | null): string {
  if (initials && initials.trim()) {
    return initials.trim().slice(0, 2).toUpperCase();
  }
  if (name && name.trim()) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  }
  return 'LH';
}

export default function UserAvatar({
  userId,
  name,
  initials,
  hasAvatar = false,
  avatarVersion,
  previewUrl,
  size = 'md',
  className = '',
  ringClassName = '',
  title,
}: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [userId, hasAvatar, avatarVersion, previewUrl]);

  const resolvedSrc = previewUrl
    ? previewUrl
    : hasAvatar && userId != null
    ? `/api/profile/avatar/${encodeURIComponent(String(userId))}${
        avatarVersion ? `?v=${encodeURIComponent(String(avatarVersion))}` : ''
      }`
    : null;

  const displayInitials = computeInitials(name, initials);

  return (
    <span
      title={title}
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 select-none bg-[#092342] text-white font-extrabold ${SIZE_CLASSES[size]} ${ringClassName} ${className}`}
    >
      {resolvedSrc && !imgError ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolvedSrc}
          alt={displayInitials}
          onError={() => setImgError(true)}
          className="h-full w-full object-cover object-center"
        />
      ) : (
        <span aria-hidden="true">{displayInitials}</span>
      )}
    </span>
  );
}
