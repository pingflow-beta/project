/**
 * Environment Validation Script
 * 
 * Ensures all required environment variables are present before the application
 * starts. This prevents deep crashes during runtime due to missing configuration.
 */

const requiredEnvVars = [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'CLERK_SECRET_KEY',
    'CLERK_PUBLISHABLE_KEY',
    
    // Payments
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
    
    // Cloudflare R2
    'CLOUDFLARE_ACCOUNT_ID',
    'CLOUDFLARE_ACCESS_KEY_ID',
    'CLOUDFLARE_SECRET_ACCESS_KEY',
    'CLOUDFLARE_BUCKET_NAME',
    
    // Redis (optional but recommended in prod)
    // 'REDIS_HOST',
];

function validateEnv() {
    const missing = [];

    for (const envVar of requiredEnvVars) {
        if (!process.env[envVar]) {
            missing.push(envVar);
        }
    }

    if (missing.length > 0) {
        console.error('🚨 CRITICAL ERROR: Missing required environment variables:');
        missing.forEach(v => console.error(`   - ${v}`));
        console.error('Please configure them in your .env file or deployment environment.');
        process.exit(1); // Force crash on startup
    }

    console.log('✅ Environment validation passed.');
}

module.exports = validateEnv;
