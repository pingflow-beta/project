const supabase = require('../config/supabase');

class SessionRepository {
  /**
   * Fetch all sessions for a specific profile UUID.
   * @param {string} profileId 
   * @returns {Promise<array>}
   */
  async getSessionsByProfileId(profileId) {
    const { data, error } = await supabase
      .from('whatsapp_sessions')
      .select('*')
      .eq('profile_id', profileId);

    if (error) {
      console.error(`Error fetching sessions for profile_id ${profileId}:`, error.message);
      throw error;
    }
    return data || [];
  }

  /**
   * Fetch a single session by session_name.
   * @param {string} sessionName 
   * @returns {Promise<object|null>}
   */
  async getSessionByName(sessionName) {
    const { data, error } = await supabase
      .from('whatsapp_sessions')
      .select('*')
      .eq('session_name', sessionName)
      .maybeSingle();

    if (error) {
      console.error(`Error fetching session by name ${sessionName}:`, error.message);
      throw error;
    }
    return data;
  }

  /**
   * Fetch all database sessions marked as connected.
   * Used for startup auto-loading.
   * @returns {Promise<array>}
   */
  async getConnectedSessions() {
    const { data, error } = await supabase
      .from('whatsapp_sessions')
      .select('session_name')
      .eq('status', 'connected');

    if (error) {
      console.error('Error fetching connected sessions for autoload:', error.message);
      throw error;
    }
    return data || [];
  }

  /**
   * Insert or update a session's status and last active time.
   * @param {string} profileId - The local UUID of the profile
   * @param {string} sessionName - Unique session name key
   * @param {string} status - 'connected', 'linking', or 'disconnected'
   * @param {string|null} phoneNumber - The linked number (if ready)
   * @returns {Promise<void>}
   */
  async upsertSession(profileId, sessionName, status, phoneNumber = null) {
    const existing = await this.getSessionByName(sessionName);
    const updateData = {
      status,
      last_active: new Date().toISOString()
    };
    if (phoneNumber) {
      updateData.phone_number = phoneNumber;
    }

    if (existing) {
      const { error } = await supabase
        .from('whatsapp_sessions')
        .update(updateData)
        .eq('id', existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from('whatsapp_sessions')
        .insert({
          profile_id: profileId,
          session_name: sessionName,
          ...updateData
        });
      if (error) throw error;
    }
  }

  /**
   * Delete a session by session name (logout).
   * @param {string} sessionName 
   * @returns {Promise<void>}
   */
  async deleteSessionByName(sessionName) {
    const { error } = await supabase
      .from('whatsapp_sessions')
      .delete()
      .eq('session_name', sessionName);

    if (error) {
      console.error(`Error deleting session ${sessionName}:`, error.message);
      throw error;
    }
  }
}

module.exports = new SessionRepository();
