import { Webhook } from 'svix';
import { headers } from 'next/headers';
import { WebhookEvent } from '@clerk/nextjs/server';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// Server-side Supabase client with service role key for admin operations
const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: Request) {
  const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;

  if (!WEBHOOK_SECRET) {
    throw new Error('Please add CLERK_WEBHOOK_SECRET to .env.local');
  }

  // Get the headers
  const headerPayload = await headers();
  const svix_id = headerPayload.get('svix-id');
  const svix_timestamp = headerPayload.get('svix-timestamp');
  const svix_signature = headerPayload.get('svix-signature');

  if (!svix_id || !svix_timestamp || !svix_signature) {
    return NextResponse.json({ error: 'Missing svix headers' }, { status: 400 });
  }

  // Get the body
  const payload = await req.json();
  const body = JSON.stringify(payload);

  // Verify the webhook signature (SECURITY: prevents fake requests)
  const wh = new Webhook(WEBHOOK_SECRET);
  let evt: WebhookEvent;

  try {
    evt = wh.verify(body, {
      'svix-id': svix_id,
      'svix-timestamp': svix_timestamp,
      'svix-signature': svix_signature,
    }) as WebhookEvent;
  } catch (err) {
    console.error('Webhook verification failed:', err);
    return NextResponse.json({ error: 'Verification failed' }, { status: 400 });
  }

  // Handle the event
  const eventType = evt.type;

  if (eventType === 'user.created') {
    const { id, email_addresses, first_name, last_name } = evt.data;
    const email = email_addresses?.[0]?.email_address || '';
    const fullName = [first_name, last_name].filter(Boolean).join(' ') || 'Unknown';

    const normalizedEmail = email.toLowerCase().trim();
    const isSuperAdmin = normalizedEmail === 'kakkirenivishwas@gmail.com' || (process.env.SUPER_ADMIN_EMAILS || '').toLowerCase().includes(normalizedEmail);
    const isAdmin = normalizedEmail === 'kakkirenivishwas1409@gmail.com' || isSuperAdmin;

    const role = isAdmin ? 'admin' : 'user';
    const credits = isSuperAdmin ? 999999 : (isAdmin ? 10000 : 10);

    // Upsert to handle the race condition where hydrateProfile creates the profile first
    const { error } = await supabaseAdmin.from('profiles').upsert({
      clerk_id: id,
      full_name: fullName,
      email: email,
      credits: credits,
      role: role,
    }, { onConflict: 'clerk_id' });

    if (error) {
      console.error('Supabase upsert error:', error);
      return NextResponse.json({ error: 'DB upsert failed' }, { status: 500 });
    }

    console.log(`✅ New user synced: ${fullName} (${email}) with ${credits} credits, role: ${role}`);
  }

  if (eventType === 'user.updated') {
    const { id, email_addresses, first_name, last_name } = evt.data;
    const email = email_addresses?.[0]?.email_address || '';
    const fullName = [first_name, last_name].filter(Boolean).join(' ');

    const { error } = await supabaseAdmin
      .from('profiles')
      .update({ full_name: fullName, email: email })
      .eq('clerk_id', id);

    if (error) {
      console.error('Supabase update error:', error);
    }
  }

  if (eventType === 'user.deleted') {
    const { id } = evt.data;

    const { error } = await supabaseAdmin
      .from('profiles')
      .delete()
      .eq('clerk_id', id);

    if (error) {
      console.error('Supabase delete error:', error);
    }

    console.log(`🗑️ User deleted: ${id}`);
  }

  return NextResponse.json({ success: true }, { status: 200 });
}
