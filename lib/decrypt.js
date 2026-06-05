const crypto = require('crypto');

function decryptBuffer(encryptedBuffer, key, iv) {
  const decipher = crypto.createDecipheriv(
    'aes-256-cbc',
    Buffer.from(key, 'ascii'),
    Buffer.from(iv, 'ascii')
  );
  decipher.setAutoPadding(true);
  return Buffer.concat([decipher.update(encryptedBuffer), decipher.final()]);
}

module.exports = { decryptBuffer };
