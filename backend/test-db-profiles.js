require('dotenv').config();
const supabase = require('./src/config/supabase');

async function checkProfiles() {
  const { data, error } = await supabase.from('profiles').select('*');
  if (error) {
    console.error('Error fetching profiles:', error);
  } else {
    console.log('Database Profiles:');
    console.log(JSON.stringify(data, null, 2));
  }
}

checkProfiles();
