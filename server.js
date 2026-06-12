// ============================================================
// ReachAI Channel Service - Simulated Message Delivery
// ============================================================
// This is a SEPARATE SERVICE from the CRM. It simulates what
// a real channel provider (like Twilio, MSG91, Gupshup) does:
//
// 1. Receives messages from the CRM
// 2. "Delivers" them (simulated)
// 3. Calls back the CRM with status updates:
//    sent → delivered → opened → clicked (or failed)
//
// The lifecycle simulation includes realistic delays and
// failure rates to mimic real-world behavior.
// ============================================================

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ----- Configuration for realistic simulation -----
// These rates simulate real-world channel performance
const CHANNEL_CONFIG = {
  email: {
    deliveryRate: 0.92,    // 92% of emails get delivered
    openRate: 0.35,        // 35% of delivered emails get opened
    clickRate: 0.12,       // 12% of opened emails get clicked
    deliveryDelay: [1, 5], // 1-5 seconds to "deliver"
    openDelay: [5, 30],    // 5-30 seconds to "open"
    clickDelay: [3, 15],   // 3-15 seconds after open to "click"
  },
  sms: {
    deliveryRate: 0.95,
    openRate: 0.90,        // SMS has high "open" rate (read rate)
    clickRate: 0.05,       // Low click-through for SMS
    deliveryDelay: [1, 3],
    openDelay: [2, 10],
    clickDelay: [5, 20],
  },
  whatsapp: {
    deliveryRate: 0.88,
    openRate: 0.75,        // WhatsApp has "read" receipts
    clickRate: 0.15,
    deliveryDelay: [1, 4],
    openDelay: [3, 15],
    clickDelay: [5, 20],
  },
  rcs: {
    deliveryRate: 0.80,    // RCS has lower delivery (not all phones support it)
    openRate: 0.60,
    clickRate: 0.20,       // But higher engagement when delivered
    deliveryDelay: [2, 6],
    openDelay: [5, 20],
    clickDelay: [5, 15],
  },
};

const FAILURE_REASONS = [
  'Invalid recipient address',
  'Recipient inbox full',
  'Temporary delivery failure',
  'Rate limit exceeded',
  'Recipient opted out',
  'Network timeout',
  'Invalid phone number format',
  'Carrier rejected message',
];

// ----- Helper Functions -----

function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFrom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Send a status callback to the CRM
async function sendCallback(callbackUrl, data) {
  try {
    await fetch(callbackUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  } catch (err) {
    console.error(`Failed to send callback for ${data.external_id}:`, err.message);
    // In production, you'd implement retry logic here
  }
}

// Simulate the full lifecycle of a single message
async function simulateDelivery(message, config, callbackUrl) {
  const { external_id } = message;

  // Step 1: Simulate delivery attempt (with delay)
  const deliveryDelay = randomBetween(config.deliveryDelay[0], config.deliveryDelay[1]) * 1000;
  await new Promise(resolve => setTimeout(resolve, deliveryDelay));

  // Did it deliver successfully?
  if (Math.random() < config.deliveryRate) {
    // SUCCESS: Message delivered
    await sendCallback(callbackUrl, {
      external_id,
      status: 'delivered',
      timestamp: new Date().toISOString(),
    });

    // Step 2: Simulate open/read (with delay)
    const openDelay = randomBetween(config.openDelay[0], config.openDelay[1]) * 1000;
    await new Promise(resolve => setTimeout(resolve, openDelay));

    if (Math.random() < config.openRate) {
      // Message was opened/read
      await sendCallback(callbackUrl, {
        external_id,
        status: 'opened',
        timestamp: new Date().toISOString(),
      });

      // Step 3: Simulate click (with delay)
      const clickDelay = randomBetween(config.clickDelay[0], config.clickDelay[1]) * 1000;
      await new Promise(resolve => setTimeout(resolve, clickDelay));

      if (Math.random() < config.clickRate) {
        // User clicked a link in the message
        await sendCallback(callbackUrl, {
          external_id,
          status: 'clicked',
          timestamp: new Date().toISOString(),
        });
      }
    }
  } else {
    // FAILURE: Message failed to deliver
    await sendCallback(callbackUrl, {
      external_id,
      status: 'failed',
      timestamp: new Date().toISOString(),
      failure_reason: randomFrom(FAILURE_REASONS),
    });
  }
}

// ----- API Endpoints -----

// POST /api/send - Receive messages from CRM and simulate delivery
// This is the main endpoint the CRM calls when a campaign is sent
app.post('/api/send', async (req, res) => {
  const { campaign_id, messages, callback_url } = req.body;

  if (!messages || !Array.isArray(messages) || !callback_url) {
    return res.status(400).json({ error: 'messages array and callback_url are required' });
  }

  console.log(`📨 Received ${messages.length} messages for campaign ${campaign_id}`);
  console.log(`📞 Will callback to: ${callback_url}`);

  // Acknowledge receipt immediately (async processing)
  res.json({
    success: true,
    accepted: messages.length,
    message: `Processing ${messages.length} messages asynchronously`,
  });

  // Process each message asynchronously
  // In production, this would use a message queue (RabbitMQ, SQS, etc.)
  for (const message of messages) {
    const channel = message.channel || 'email';
    const config = CHANNEL_CONFIG[channel] || CHANNEL_CONFIG.email;

    // Don't await - process all messages concurrently
    simulateDelivery(message, config, callback_url).catch(err => {
      console.error(`Error simulating delivery for ${message.external_id}:`, err);
    });
  }
});

// GET /api/health - Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'reachai-channel-service' });
});

// GET /api/config - Show channel configuration (for debugging/demo)
app.get('/api/config', (req, res) => {
  res.json({ channels: CHANNEL_CONFIG });
});

// ----- Start Server -----
app.listen(PORT, () => {
  console.log(`📡 ReachAI Channel Service running on port ${PORT}`);
  console.log(`   Simulating delivery for: ${Object.keys(CHANNEL_CONFIG).join(', ')}`);
});
