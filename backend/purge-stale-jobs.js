require('dotenv').config();
const { Queue } = require('bullmq');
const { getQueueConnection } = require('./src/config/redis');
const supabase = require('./src/config/supabase');

async function purge() {
  console.log('🧹 Purging stale BullMQ jobs and DB campaigns...');
  
  const conn = getQueueConnection();
  
  const campaignQ = new Queue('pingflow_campaigns', { connection: conn });
  const messageQ  = new Queue('pingflow_messages',  { connection: conn });

  // Obliterate queues — removes ALL jobs (waiting, failed, delayed, active)
  await campaignQ.obliterate({ force: true });
  console.log('✅ pingflow_campaigns queue obliterated');
  
  await messageQ.obliterate({ force: true });
  console.log('✅ pingflow_messages queue obliterated');

  // Mark all stale "queued" DB campaigns as failed
  const { data: staleCampaigns } = await supabase
    .from('campaigns')
    .select('id')
    .eq('status', 'queued');

  if (staleCampaigns && staleCampaigns.length > 0) {
    for (const c of staleCampaigns) {
      await supabase
        .from('campaigns')
        .update({ status: 'failed', failure_reason: 'Stale campaign purged during cleanup' })
        .eq('id', c.id);
      console.log(`🗑️ Marked campaign ${c.id} as failed`);
    }
  } else {
    console.log('No stale queued campaigns in DB');
  }

  console.log('✅ Purge complete. You can now start fresh campaigns.');
  process.exit(0);
}

purge().catch(err => {
  console.error('Purge failed:', err);
  process.exit(1);
});
