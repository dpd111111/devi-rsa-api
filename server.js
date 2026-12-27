const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// Render / Server Environment Variables
const PORT = process.env.PORT || 3000;
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN; // Meta Permanent Access Token
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID; // Meta WhatsApp Phone Number ID

// Helper: WhatsApp Template bhejne ka function
async function sendWhatsAppTemplate(to, templateName, components = []) {
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    console.log(`[DEMO MODE] To: ${to} | Template: ${templateName}`, components);
    return { demo: true, to, templateName };
  }

  const url = `https://graph.facebook.com/v20.0/${PHONE_NUMBER_ID}/messages`;
  const payload = {
    messaging_product: 'whatsapp',
    to: to.replace(/\D/g, ''), // Sirf digits (e.g. 919643217032)
    type: 'template',
    template: {
      name: templateName,
      language: { code: 'en' },
      components
    }
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json();
  console.log('Meta Response:', data);
  return data;
}

// Helper: IST Time check karne ke liye
function getISTHour() {
  const now = new Date();
  const istTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  return istTime.getHours();
}

// 1. Health Check
app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'Devi RSA WhatsApp API', istHour: getISTHour() });
});

// 2. Ticket Register ya Waiting Alert (Auto rule: 4 PM ke baad ya 2+ active tickets)
app.post('/api/ticket/create', async (req, res) => {
  try {
    const { riderPhone, ticketId, activeTicketsCount = 0 } = req.body;
    const hour = getISTHour();

    // 6 PM (18:00) ke baad: Auto-Cancel & Kal Assign
    if (hour >= 18) {
      const result = await sendWhatsAppTemplate(riderPhone, 'devi_rsa_6pm_cancel');
      return res.json({ status: 'cancelled_6pm', result });
    }

    // 4 PM (16:00) ke baad YA pehle se 2+ active tickets: Waiting Alert
    if (hour >= 16 && activeTicketsCount >= 1 || activeTicketsCount >= 2) {
      const result = await sendWhatsAppTemplate(riderPhone, 'devi_rsa_waiting_alert');
      return res.json({ status: 'waiting', result });
    }

    // Normal Case: Ticket Register / Thanks
    const result = await sendWhatsAppTemplate(riderPhone, 'devi_rsa_ticket_register', [
      {
        type: 'body',
        parameters: [{ type: 'text', text: String(ticketId) }]
      }
    ]);
    res.json({ status: 'registered', result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Direct Template Bhejne ke liye (Approved / Rejected / TL Alert / 6PM Cancel)
app.post('/api/whatsapp/send', async (req, res) => {
  try {
    const { to, templateName, params = [] } = req.body;
    const components = params.length > 0
      ? [{
          type: 'body',
          parameters: params.map(val => ({ type: 'text', text: String(val) }))
        }]
      : [];

    const result = await sendWhatsAppTemplate(to, templateName, components);
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Devi RSA API running on port ${PORT}`);
});
