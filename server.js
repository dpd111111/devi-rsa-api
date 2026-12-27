import express from "express";
import cors from "cors";

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const GOOGLE_SHEET_URL = process.env.GOOGLE_SHEET_URL;

// Shared tickets store (memory + auto-synced to Google Sheet)
let tickets = [];

// Helper: Phone number clean karke 91 lagana
function formatPhone(phone) {
  let cleaned = String(phone || "").replace(/\D/g, "");
  if (cleaned.length === 10) cleaned = "91" + cleaned;
  return cleaned;
}

// Helper: Ticket create ya update hone par Google Sheet mein sync karna
async function syncToGoogleSheet(ticket) {
  if (!GOOGLE_SHEET_URL) return;
  try {
    await fetch(GOOGLE_SHEET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ticket),
    });
  } catch (err) {
    console.error("Google Sheet Sync Error:", err.message);
  }
}

// Helper: Meta WhatsApp API se template bhejne ke liye
async function sendWhatsAppTemplate(to, templateName, components = []) {
  const phone = formatPhone(to);
  if (!PHONE_NUMBER_ID || !WHATSAPP_TOKEN) {
    throw new Error("PHONE_NUMBER_ID or WHATSAPP_TOKEN missing in Render env");
  }

  const payload = {
    messaging_product: "whatsapp",
    to: phone,
    type: "template",
    template: {
      name: templateName,
      language: { code: "en" },
      ...(components.length > 0 ? { components } : {}),
    },
  };

  const response = await fetch(
    `https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  const data = await response.json();
  console.log("Meta Response:", JSON.stringify({ templateName, to: phone, data }));
  return data;
}

// Health check
app.get("/", (req, res) => {
  res.json({
    status: "OK",
    service: "Revfin RSA WhatsApp & Sync API",
    googleSheetSync: Boolean(GOOGLE_SHEET_URL),
  });
});

// 1. Naya ticket create + auto WhatsApp alert
app.post("/api/ticket/create", async (req, res) => {
  try {
    const { riderPhone, ticketId, activeTicketsCount = 0 } = req.body;
    const nowIST = new Date(
      new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
    );
    const hour = nowIST.getHours();

    // 6 PM (18:00) ke baad auto-cancel
    if (hour >= 18) {
      const result = await sendWhatsAppTemplate(riderPhone, "devi_rsa_6pm_cancel");
      return res.json({ status: "cancelled_6pm", result });
    }

    // 4 PM (16:00) ke baad YA pehle se 2+ active tickets: Waiting Alert
    if ((hour >= 16 && activeTicketsCount >= 1) || activeTicketsCount >= 2) {
      const result = await sendWhatsAppTemplate(riderPhone, "devi_rsa_waiting_alert");
      return res.json({ status: "waiting", result });
    }

    // Normal Case: Ticket Register
    const result = await sendWhatsAppTemplate(
      riderPhone,
      "devi_rsa_ticket_register",
      [
        {
          type: "body",
          parameters: [{ type: "text", text: String(ticketId) }],
        },
      ]
    );
    return res.json({ status: "registered", result });
  } catch (err) {
    console.error("Ticket Create Error:", err);
    return res.status(500).json({ error: err.message });
  }
});

// 2. Direct Template Bhejne ke liye (Approved / Rejected / TL / Tech / Completed)
app.post("/api/whatsapp/send", async (req, res) => {
  try {
    const { to, templateName, params = [] } = req.body;
    const components =
      Array.isArray(params) && params.length > 0
        ? [
            {
              type: "body",
              parameters: params.map((val) => ({
                type: "text",
                text: String(val ?? "-"),
              })),
            },
          ]
        : [];

    const result = await sendWhatsAppTemplate(to, templateName, components);
    return res.json({ success: true, result });
  } catch (err) {
    console.error("WhatsApp Send Error:", err);
    return res.status(500).json({ error: err.message });
  }
});

// 3. Saare tickets fetch karne ke liye (Ops, Field, Tech ke liye)
app.get("/api/tickets", (req, res) => {
  res.json({ tickets });
});

// 4. Naya ticket save karne + Google Sheet sync
app.post("/api/tickets", (req, res) => {
  const newTicket = {
    ...req.body,
    id: req.body.id || `RSA-${Date.now()}`,
    createdAt: new Date().toISOString(),
  };
  tickets.unshift(newTicket);
  syncToGoogleSheet(newTicket);
  res.status(201).json({ success: true, ticket: newTicket });
});

// 5. Ticket update karne + Google Sheet sync
app.put("/api/tickets/:id", (req, res) => {
  const idx = tickets.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: "Ticket not found" });
  }
  tickets[idx] = {
    ...tickets[idx],
    ...req.body,
    updatedAt: new Date().toISOString(),
  };
  syncToGoogleSheet(tickets[idx]);
  res.json({ success: true, ticket: tickets[idx] });
});

// Single app.listen bilkul end mein
app.listen(PORT, () => {
  console.log(`Revfin RSA API running on port ${PORT}`);
});
