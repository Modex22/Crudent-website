import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCb);
function hiddenPrompt(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || !process.stdin.setRawMode) return reject(new Error('Run this in an interactive terminal.'));
    let value = '';
    process.stdout.write(label);
    process.stdin.setRawMode(true); process.stdin.resume();
    const finish = (v) => { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.removeListener('data', onData); process.stdout.write('\n'); resolve(v); };
    const onData = (buf) => {
      for (const byte of buf) {
        if (byte === 3) { process.stdin.setRawMode(false); process.exit(130); }
        if (byte === 13 || byte === 10) return finish(value);
        if (byte === 8 || byte === 127) value = value.slice(0, -1);
        else if (byte >= 32) value += String.fromCharCode(byte);
      }
    };
    process.stdin.on('data', onData);
  });
}
const password = await hiddenPrompt('New admin password (minimum 14 characters): ');
if (password.length < 14) { console.error('Password must be at least 14 characters.'); process.exit(1); }
const salt = randomBytes(16);
const digest = await scrypt(password, salt, 64);
console.log(`scrypt$${salt.toString('base64url')}$${digest.toString('base64url')}`);
