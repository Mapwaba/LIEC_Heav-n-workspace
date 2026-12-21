import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getDb, withTransaction } from '@/lib/db';
import { sendEmail } from '@/lib/emailService';
import { processDueSecondInstalmentReminders } from '@/lib/secondInstalmentReminders';

/**
 * LIEC Heav'n — Second and Final Instalment Automatic Reminders Cron Endpoint
 *
 * Schedule: Daily at 07:00 UTC (0 7 * * *) via vercel.json
 * Auth: Authorization: Bearer <CRON_SECRET> or x-cron-auth: <CRON_SECRET>
 */

function secureTimingSafeEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'utf-8');
    const bufB = Buffer.from(b, 'utf-8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function verifyCronAuthentication(req: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) {
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
      console.error('[CRON_AUTH_FATAL] CRON_SECRET is not configured in production environment.');
    }
    return false;
  }
  const authHeader = (req.headers.get('authorization') || '').trim();
  const xCronHeader = (req.headers.get('x-cron-auth') || '').trim();
  if (authHeader.startsWith('Bearer ')) {
    if (secureTimingSafeEqual(authHeader.substring(7).trim(), configuredSecret)) return true;
  }
  if (xCronHeader && secureTimingSafeEqual(xCronHeader, configuredSecret)) return true;
  return false;
}

export async function GET(req: NextRequest) {
  if (!verifyCronAuthentication(req)) {
    return NextResponse.json(
      { error: 'Unauthorized: Missing or invalid CRON_SECRET authentication header.' },
      { status: 401 }
    );
  }

  try {
    const db = await getDb();
    const summary = await processDueSecondInstalmentReminders(db, {
      withTransaction,
      sendReminderEmail: async ({ to, subject, html, text, idempotencyKey }) => {
        const res = await sendEmail({ to, subject, html, text, idempotencyKey });
        return {
          success: Boolean(res.success),
          messageId: res.messageId || undefined,
          error: res.error || undefined,
        };
      },
      batchLimit: 25,
    });

    return NextResponse.json({
      ok: true,
      ...summary,
    });
  } catch (err: any) {
    console.error('[CRON_SECOND_INSTALMENT_REMINDERS] Error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to process second instalment reminders' },
      { status: 500 }
    );
  }
}
