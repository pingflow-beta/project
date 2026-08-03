const supabase = require('../config/supabase');

class TemplateRepository {
  /**
   * Fetch all templates for a specific profile ID.
   * @param {string} profileId - The user clerk ID or profile ID depending on implementation
   * @returns {Promise<array>}
   */
  async getTemplatesByProfileId(profileId) {
    const { data, error } = await supabase
      .from('templates')
      .select('*')
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error(`Error listing templates for profile_id ${profileId}:`, error.message);
      throw error;
    }
    return data || [];
  }

  /**
   * Create a new message template.
   * @param {object} templateData 
   * @returns {Promise<object>}
   */
  async createTemplate({ profileId, title, content, mediaUrl = null, mediaType = null }) {
    const { data, error } = await supabase
      .from('templates')
      .insert({
        profile_id: profileId,
        title,
        content,
        media_url: mediaUrl,
        media_type: mediaType,
        status: 'active'
      })
      .select();

    if (error) {
      console.error('Error inserting template to database:', error.message);
      throw error;
    }
    return data[0];
  }
}

module.exports = new TemplateRepository();
