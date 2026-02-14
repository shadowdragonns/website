async function verifyTurnstile(secret, token, ip) {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);

  const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form
  });

  const data = await resp.json().catch(() => ({}));
  return !!data.success;
}

function clean(s, max) {
  return String(s || "").replace(/\r/g, "").trim().slice(0, max);
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response("Bad Request (invalid JSON)", { status: 400 });
  }

  const email = clean(body.email, 320).toLowerCase();
  const subject = clean(body.subject, 120);
  const message = clean(body.message, 5000);
  const turnstile = clean(body.turnstile, 2048);

  if (!email || !email.includes("@")) return new Response("Email is required", { status: 400 });
  if (!message) return new Response("Message is required", { status: 400 });
  if (!turnstile) return new Response("Captcha required", { status: 400 });

  const ip = request.headers.get("CF-Connecting-IP") || "";
  const ok = await verifyTurnstile(env.TURNSTILE_SECRET, turnstile, ip);
  if (!ok) return new Response("Captcha failed", { status: 400 });

  const ticketId = `T${Date.now().toString(36).toUpperCase()}`;

  const emailPayload = {
    From: env.FROM_EMAIL,
    To: env.SUPPORT_TO_EMAIL,
    Subject: subject ? `[Support ${ticketId}] ${subject}` : `[Support ${ticketId}] New message`,
    TextBody:
      `Ticket: ${ticketId}\n` +
      `From: ${email}\n` +
      `IP: ${ip}\n` +
      `Time: ${new Date().toISOString()}\n\n` +
      `${message}\n`,
    ReplyTo: email
  };

  const resp = await fetch("https://api.postmarkapp.com/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "X-Postmark-Server-Token": env.POSTMARK_TOKEN
    },
    body: JSON.stringify(emailPayload)
  });

  if (!resp.ok) {
    const err = await resp.text().catch(() => "");
    return new Response(`Email send failed: ${resp.status}\n${err}`, { status: 502 });
  }

  return new Response("OK", { status: 200 });
}

