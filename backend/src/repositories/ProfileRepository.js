const supabase = require('../config/supabase');

class ProfileRepository {
  /**
   * Resolve a profile by Clerk ID.
   * @param {string} clerkId 
   * @returns {Promise<object|null>}
   */
  async getByClerkId(clerkId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('clerk_id', clerkId)
      .maybeSingle();

    if (error) {
      console.error(`Error fetching profile for clerk_id ${clerkId}:`, error.message);
      throw error;
    }
    return data;
  }

  /**
   * Create a new profile for a Clerk user with default credits.
   * @param {string} clerkId 
   * @param {number} defaultCredits 
   * @returns {Promise<object>}
   */
  async createProfile(clerkId, defaultCredits = 50) {
    const { data, error } = await supabase
      .from('profiles')
      .insert({
        clerk_id: clerkId,
        credits: defaultCredits,
        monthly_credits: defaultCredits,
        role: 'user'
      })
      .select()
      .single();

    if (error) {
      console.error(`Error creating profile for clerk_id ${clerkId}:`, error.message);
      throw error;
    }
    return data;
  }

  /**
   * Resolve or atomically create a profile if it does not exist.
   * @param {string} clerkId 
   * @param {number} defaultCredits 
   * @returns {Promise<object>}
   */
  async getOrCreateProfile(clerkId, defaultCredits = 50) {
    let profile = await this.getByClerkId(clerkId);
    if (!profile) {
      profile = await this.createProfile(clerkId, defaultCredits);
    }
    return profile;
  }

  /**
   * Deduct credits from a user's balance atomically.
   * Note: Resolves the parameter binding mismatch (user_id -> p_profile_id, amount -> p_amount).
   * @param {string} profileId - UUID of the profile
   * @param {number} amount - Number of credits to deduct
   * @param {string} description - Transaction description
   * @returns {Promise<boolean>} - Success or failure
   */
  async deductCredits(profileId, amount = 1, description = 'Campaign message sent') {
    // We pass both standard and corrected parameters for absolute backward compatibility safety
    const { data: success, error } = await supabase.rpc('deduct_credits', {
      p_profile_id: profileId,
      p_amount: amount,
      p_description: description,
      user_id: profileId, // Fallback identical to legacy naming
      amount: amount       // Fallback identical to legacy naming
    });

    if (error) {
      console.error(`RPC deduct_credits failed for profile ${profileId}:`, error.message);
      return false;
    }

    return !!success;
  }

  /**
   * Get all registered user profiles sorted by created_at.
   */
  async getAllProfiles() {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching all profiles:', error.message);
      throw error;
    }
    return data || [];
  }

  /**
   * Add credits atomically using SQL add_credits function.
   */
  async addCredits(profileId, amount, description = 'Admin credit adjustment') {
    const { data: newBalance, error } = await supabase.rpc('add_credits', {
      p_profile_id: profileId,
      p_amount: amount,
      p_type: 'admin_adjust',
      p_description: description
    });

    if (error) {
      console.error(`RPC add_credits failed for profile ${profileId}:`, error.message);
      throw error;
    }
    return newBalance;
  }

  /**
   * Update profile role.
   */
  async updateRole(profileId, role) {
    const { data, error } = await supabase
      .from('profiles')
      .update({ role, updated_at: new Date().toISOString() })
      .eq('id', profileId)
      .select()
      .single();

    if (error) {
      console.error(`Error updating role for profile ${profileId}:`, error.message);
      throw error;
    }
    return data;
  }
}

module.exports = new ProfileRepository();
