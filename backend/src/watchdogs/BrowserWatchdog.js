const { exec } = require('child_process');
const WhatsAppService = require('../services/WhatsAppService');

/**
 * BrowserWatchdog
 * Periodically monitors the OS for zombie Chromium processes that failed 
 * to shut down when whatsapp-web.js crashed or disconnected abruptly.
 */
class BrowserWatchdog {
    
    start(intervalMs = 60000) {
        console.log('🐕 [BrowserWatchdog] Initialized memory leak protection.');
        setInterval(() => this._scan(), intervalMs);
    }

    async _scan() {
        try {
            const chromiumCount = await this._countChromiumProcesses();
            
            // Note: WhatsAppService tracks active sessions in clients Map
            const activeSessions = WhatsAppService.clients ? WhatsAppService.clients.size : 0;
            
            // Allow a buffer (1.5x) for browsers currently booting up or shutting down
            const alertThreshold = Math.ceil(activeSessions * 1.5) + 1; 

            if (chromiumCount > alertThreshold) {
                console.error(`🚨 [BrowserWatchdog] MEMORY LEAK ALERT: Found ${chromiumCount} Chromium instances but only ${activeSessions} active WhatsApp sessions!`);
                
                if (process.platform === 'win32') {
                    console.warn(`🐕 [BrowserWatchdog] Running on Windows. Skipping aggressive process kill to avoid closing user's personal browser.`);
                    return;
                }

                console.warn(`🔪 [BrowserWatchdog] Aggressively reaping zombie Chromium processes to protect VPS memory...`);
                await this._killZombieBrowsers();
                
                // Notify admin control plane
                const SocketManager = require('../sockets/SocketManager');
                if (SocketManager.io) {
                    SocketManager.io.to('admin_telemetry_room').emit('admin_alert', { 
                        type: 'zombie_browser_reaped', 
                        profileId: 'system', 
                        payload: { message: `Reaped ${chromiumCount - activeSessions} zombie browsers` }, 
                        timestamp: Date.now() 
                    });
                }
            }

        } catch (err) {
            console.error('❌ [BrowserWatchdog] Scan failed:', err.message);
        }
    }

    _countChromiumProcesses() {
        return new Promise((resolve) => {
            const isWindows = process.platform === 'win32';
            const cmd = isWindows 
                ? 'tasklist | findstr /I "chrome.exe chromium.exe"' 
                : 'ps aux | grep -iE "chrome|chromium" | grep -v grep';

            exec(cmd, (error, stdout) => {
                if (error) {
                    // If no processes found, grep/findstr exits with non-zero
                    return resolve(0);
                }
                const count = stdout.trim().split('\n').filter(line => line.trim().length > 0).length;
                resolve(count);
            });
        });
    }

    _killZombieBrowsers() {
        return new Promise((resolve) => {
            const isWindows = process.platform === 'win32';
            // Aggressive SIGKILL
            const cmd = isWindows 
                ? 'taskkill /F /IM chrome.exe /IM chromium.exe' 
                : 'killall -9 chrome chromium';

            exec(cmd, (error) => {
                if (error) {
                    console.warn(`⚠️ [BrowserWatchdog] Kill command returned an error, possibly no processes were matched: ${error.message}`);
                }
                resolve();
            });
        });
    }
}

module.exports = new BrowserWatchdog();
