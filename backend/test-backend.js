console.log('1. Starting diagnostic...');
const fs = require('fs');
const path = require('path');

console.log('2. Requiring dotenv...');
require('dotenv').config();

console.log('3. Requiring express...');
const express = require('express');

console.log('4. Requiring http...');
const http = require('http');

console.log('5. Requiring socket.io...');
const { Server } = require('socket.io');

console.log('6. Requiring cors...');
const cors = require('cors');

console.log('7. Requiring whatsapp-web.js (This might take a moment)...');
try {
  const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
  console.log('✅ Required whatsapp-web.js successfully!');
} catch (e) {
  console.error('❌ Error requiring whatsapp-web.js:', e.message);
}

console.log('8. Requiring @supabase/supabase-js...');
const { createClient } = require('@supabase/supabase-js');

console.log('9. Requiring @aws-sdk/client-s3...');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

console.log('10. Requiring multer...');
const multer = require('multer');

console.log('11. Creating express app...');
const app = express();
app.get('/ping', (req, res) => res.send('pong'));

console.log('12. Starting server...');
const server = http.createServer(app);
server.listen(3005, () => {
  console.log('✅ Server is listening on port 3005!');
  process.exit(0);
});
