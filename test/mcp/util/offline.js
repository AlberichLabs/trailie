import http from 'node:http';
import https from 'node:https';

// Makes all requests fail at once
function refuse() {
  throw new Error('offline');
}

globalThis.fetch = async () => refuse();
http.request = refuse;
https.request = refuse;
