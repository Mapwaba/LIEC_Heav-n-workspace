'use client';

import React from 'react';
import UserAvatar from './UserAvatar';

export interface RecordViewerItem {
  user_id: string;
  initials: string;
  has_avatar: boolean;
  avatar_updated_at: number | null;
}

interface RecordPresenceAvatarsProps {
  viewers: RecordViewerItem[];
}

/**
 * Compact, ServiceNow-inspired overlapping avatar indicator for student record collaboration.
 * Displays ONLY circular avatars (profile photo when available, otherwise initials).
 * No names, emails, job titles, counters, or extra text.
 */
export default function RecordPresenceAvatars({ viewers }: RecordPresenceAvatarsProps) {
  if (!viewers || viewers.length === 0) return null;

  return (
    <div
      data-testid="record-presence-avatars"
      aria-label="Active record viewers"
      className="flex items-center -space-x-2 shrink-0 pl-2"
    >
      {viewers.map((viewer) => (
        <UserAvatar
          key={viewer.user_id}
          userId={viewer.user_id}
          initials={viewer.initials}
          hasAvatar={viewer.has_avatar}
          avatarVersion={viewer.avatar_updated_at}
          size="sm"
          ringClassName="ring-2 ring-white shadow-xs"
        />
      ))}
    </div>
  );
}
