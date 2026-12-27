const fs = require('node:fs');
const url = new URL(process.env.NEXUS_DESKTOP_URL || '');
if (url.protocol !== 'https:' || url.username || url.password) throw new Error('NEXUS_DESKTOP_URL must be a trusted HTTPS app URL');
fs.writeFileSync('connection.json', JSON.stringify({ url: url.href }, null, 2) + '\n');
