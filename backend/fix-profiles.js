require('dotenv').config();
const supabase = require('./src/config/supabase');
const { clerkClient } = require('@clerk/clerk-sdk-node');

async function fixProfiles() {
  try {
    const { data: profiles, error } = await supabase.from('profiles').select('*');
    if (error) throw error;

    for (const profile of profiles) {
      if (!profile.email) {
        console.log(`Syncing profile for Clerk ID: ${profile.clerk_id}`);
        const user = await clerkClient.users.getUser(profile.clerk_id);
        const email = user.emailAddresses?.[0]?.emailAddress || null;
        
        let fullName = [user.firstName, user.lastName].filter(Boolean).join(' ');
        if (!fullName) {
          fullName = email ? email.split('@')[0] : 'Unknown';
        }

        if (email) {
          const normalizedEmail = email.toLowerCase().trim();
          const isSuperAdmin = normalizedEmail === 'kakkirenivishwas@gmail.com' || 
            (process.env.SUPER_ADMIN_EMAILS || '').toLowerCase().includes(normalizedEmail);
          const isAdmin = normalizedEmail === 'kakkirenivishwas1409@gmail.com' || isSuperAdmin;
          
          const role = isAdmin ? 'admin' : 'user';
          // If we want to assign default admin credits
          const credits = isSuperAdmin ? 999999 : (isAdmin ? 10000 : profile.credits || 10);

          console.log(`Updating ${profile.clerk_id}: email=${email}, name=${fullName}, role=${role}, credits=${credits}`);

          const { error: updateError } = await supabase
            .from('profiles')
            .update({
              email,
              full_name: fullName,
              role,
              credits
            })
            .eq('clerk_id', profile.clerk_id);

          if (updateError) {
            console.error(`Failed to update profile ${profile.clerk_id}:`, updateError.message);
          } else {
            console.log(`✅ Successfully synced and updated profile for ${email}`);
          }
        }
      }
    }
  } catch (err) {
    console.error('Failed to fix profiles:', err.message);
  }
}

fixProfiles();
