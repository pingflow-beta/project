module.exports = {
  apps: [
    {
      name: 'pingflow-api',
      script: './server.js',
      instances: 'max', // Use all available CPUs
      exec_mode: 'cluster', // Enables Node.js cluster module for load balancing
      watch: false,
      max_memory_restart: '1G', // Restart if memory exceeds 1GB to prevent OOM
      env: {
        NODE_ENV: 'development',
      },
      env_production: {
        NODE_ENV: 'production',
      },
      // Graceful shutdown configuration
      kill_timeout: 30000, // Wait up to 30s for graceful shutdown before SIGKILL
      listen_timeout: 10000, // Wait 10s for the app to signal it's ready
      // Log management
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      error_file: 'logs/pingflow-error.log',
      out_file: 'logs/pingflow-out.log',
      merge_logs: true,
    },
    // Future expansion: we can add dedicated worker processes here
    // to isolate Puppeteer memory from the API event loop.
    // {
    //   name: 'pingflow-worker',
    //   script: './src/workers/bootstrapWorkers.js',
    //   instances: 1, // Start with 1, scale up as needed
    //   exec_mode: 'fork',
    //   ...
    // }
  ]
};
