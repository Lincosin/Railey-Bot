import test from 'node:test';
import assert from 'node:assert/strict';
import { DisconnectReason } from '@whiskeysockets/baileys';
import { calculateReconnectDelay, evaluateDisconnect } from '../src/core/connection.js';
import {
  extractMessageText,
  extractSenderJid,
  handleIncomingMessage,
  isTestPingText,
  shouldProcessMessage
} from '../src/core/messageHandler.js';

test('calculateReconnectDelay menerapkan exponential backoff dengan batas maksimum', () => {
  assert.equal(calculateReconnectDelay(1, { baseDelayMs: 2000, maxDelayMs: 60000 }), 2000);
  assert.equal(calculateReconnectDelay(2, { baseDelayMs: 2000, maxDelayMs: 60000 }), 4000);
  assert.equal(calculateReconnectDelay(3, { baseDelayMs: 2000, maxDelayMs: 60000 }), 8000);
  assert.equal(calculateReconnectDelay(10, { baseDelayMs: 2000, maxDelayMs: 60000 }), 60000);
});

test('evaluateDisconnect menangani logout, duplikasi sesi, dan putus jaringan sementara', () => {
  const loggedOutDecision = evaluateDisconnect(
    { error: { output: { statusCode: DisconnectReason.loggedOut } } },
    1
  );
  assert.equal(loggedOutDecision.shouldReconnect, false);
  assert.equal(loggedOutDecision.isLoggedOut, true);
  assert.equal(loggedOutDecision.statusCode, 401);

  const replacedDecision = evaluateDisconnect(
    { error: { output: { statusCode: DisconnectReason.connectionReplaced } } },
    1
  );
  assert.equal(replacedDecision.shouldReconnect, false);
  assert.equal(replacedDecision.isLoggedOut, false);
  assert.equal(replacedDecision.statusCode, 440);

  const timedOutDecision = evaluateDisconnect(
    { error: { output: { statusCode: DisconnectReason.timedOut } } },
    2,
    10
  );
  assert.equal(timedOutDecision.shouldReconnect, true);
  assert.equal(timedOutDecision.isLoggedOut, false);

  const maxAttemptDecision = evaluateDisconnect(
    { error: { output: { statusCode: DisconnectReason.timedOut } } },
    11,
    10
  );
  assert.equal(maxAttemptDecision.shouldReconnect, false);
});

test('extractMessageText dan shouldProcessMessage menyaring pesan dengan benar', () => {
  assert.equal(extractMessageText({ conversation: '  !ping  ' }), '!ping');
  assert.equal(
    extractMessageText({ extendedTextMessage: { text: 'tes' } }),
    'tes'
  );
  assert.equal(
    extractMessageText({ imageMessage: { caption: '!sticker' } }),
    '!sticker'
  );

  // Tolak pesan dari diri sendiri (fromMe)
  assert.equal(
    shouldProcessMessage(
      { key: { remoteJid: '628123456789@s.whatsapp.net', fromMe: true }, message: { conversation: 'ping' } },
      'notify'
    ),
    false
  );

  // Tolak status@broadcast
  assert.equal(
    shouldProcessMessage(
      { key: { remoteJid: 'status@broadcast', fromMe: false }, message: { conversation: 'ping' } },
      'notify'
    ),
    false
  );

  // Terima pesan valid
  const validMsg = {
    key: {
      remoteJid: '628123456789@s.whatsapp.net',
      fromMe: false,
      id: 'MSG-001'
    },
    message: { conversation: 'ping' }
  };
  assert.equal(shouldProcessMessage(validMsg, 'notify'), true);
  assert.equal(extractSenderJid(validMsg), '628123456789@s.whatsapp.net');
  assert.equal(isTestPingText('!ping'), true);
  assert.equal(isTestPingText('tes'), true);
  assert.equal(isTestPingText('halo'), false);
});

test('handleIncomingMessage membalas "Bot aktif" untuk pesan uji Fase 2', async () => {
  const sentMessages = [];
  const mockSocket = {
    sendMessage: async (jid, content, options) => {
      sentMessages.push({ jid, content, options });
      return { key: { id: 'SENT-1' } };
    }
  };

  const incomingTestMsg = {
    key: {
      remoteJid: '628123456789@s.whatsapp.net',
      fromMe: false,
      id: 'TEST-MSG-1'
    },
    message: { conversation: '!ping' }
  };

  const result = await handleIncomingMessage(mockSocket, incomingTestMsg, 'notify');
  assert.equal(result.handled, true);
  assert.equal(result.reply, 'Bot aktif');
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].jid, '628123456789@s.whatsapp.net');
  assert.deepEqual(sentMessages[0].content, { text: 'Bot aktif' });
});
