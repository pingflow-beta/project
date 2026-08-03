import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createClient } from '@supabase/supabase-js';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function GET(request: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: profile, error } = await supabaseAdmin
      .from('profiles')
      .select('terms_accepted_at')
      .eq('clerk_id', userId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        // Profile might not be created yet by webhook, treat as not accepted
        return NextResponse.json({ terms_accepted_at: null });
      }
      throw error;
    }

    return NextResponse.json({ terms_accepted_at: profile?.terms_accepted_at || null });
  } catch (error: any) {
    console.error('Error fetching profile status:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
