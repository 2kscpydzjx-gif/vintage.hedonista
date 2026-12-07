import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const env = (name: string) => Deno.env.get(name) ?? "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const BOT_TOKEN = env("TELEGRAM_BOT_TOKEN");
const CHAT_ID = env("TELEGRAM_CHAT_ID");
const SECRET = env("TELEGRAM_WEBHOOK_SECRET");

const html = (value: unknown): string => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const display = (value: unknown, fallback = "Не вказано") => String(value ?? "").trim() || fallback;
const price = (value: unknown) => `${Number(value ?? 0).toLocaleString("uk-UA", { maximumFractionDigits: 2 })} грн`;
const errorText = (error: unknown) => error instanceof Error ? error.message : JSON.stringify(error);

async function telegram(method: string, payload: Record<string, unknown>) {
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: CHAT_ID, ...payload }),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(`Telegram ${method}: ${result.description ?? response.status}`);
  return result;
}

async function getOne(table: string, column: string, value: string) {
  const { data, error } = await db.from(table).select("*").eq(column, value).maybeSingle();
  if (error) throw error;
  return data;
}

async function markStatus(orderId: string, status: "sent" | "failed", lastError: string | null = null) {
  const { error } = await db.from("telegram_order_notifications").update({
    status, updated_at: new Date().toISOString(),
    sent_at: status === "sent" ? new Date().toISOString() : null,
    last_error: lastError,
  }).eq("order_id", orderId).eq("status", "processing");
  if (error) throw error;
}

async function notifyOrder(orderId: string) {
  // Reserve atomically before sending. Duplicate requests are skipped.
  const { data: claimed, error: claimError } = await db.rpc("vh_claim_telegram_notification", { p_order_id: orderId });
  if (claimError) throw claimError;
  if (!claimed) return { success: true, skipped: true, reason: "Already sent or processing" };

  let notificationSent = false;
  let photoSent = false;
  try {
    const order = await getOne("orders", "id", orderId);
    if (!order) throw new Error("Order not found");
    const isCapsule = Boolean(order.capsule_id);
    let title = display(order.product_name, "Товар");
    let photoUrl: string | null = null;
    const { data: orderItems, error: itemError } = await db.from("order_items")
      .select("product_id,product_name,unit_price").eq("order_id", order.id)
      .order("created_at", { ascending: true });
    if (itemError) throw itemError;
    let items: Array<{ product_name: string; unit_price: number; product_id: string }> = orderItems ?? [];

    if (isCapsule) {
      const capsule = await getOne("capsules", "id", order.capsule_id);
      if (!capsule) throw new Error("Capsule not found");
      title = display(capsule.title, title);
      if (order.capsule_look_id) {
        const look = await getOne("capsule_looks", "id", order.capsule_look_id);
        if (look?.capsule_id === order.capsule_id) photoUrl = look.image_url || null;
      }
      photoUrl ||= capsule.cover_image || null;
      if (!items.length) throw new Error("Capsule has no order items");
    } else {
      if (!items.length && order.product_id) items = [{ product_id: order.product_id, product_name: title, unit_price: Number(order.amount ?? 0) }];
      if (!items.length) throw new Error("Order has no order items");
      if (items.length === 1) {
      const { data, error } = await db.from("product_images")
        .select("image_url,is_cover,sort_order").eq("product_id", items[0].product_id)
        .order("is_cover", { ascending: false }).order("sort_order", { ascending: true }).limit(1);
      if (error) throw error;
      photoUrl = data?.[0]?.image_url || null;
      }
    }

    const number = display(order.order_number, "—");
    const type = isCapsule ? "КАПСУЛА" : items.length > 1 ? "ЗАМОВЛЕННЯ" : "ТОВАР";
    const customer = display(order.customer_name || [order.first_name, order.last_name].filter(Boolean).join(" "));
    const contacts = [
      order.phone ? `📞 ${html(order.phone)}` : "",
      order.telegram ? `💬 Telegram: ${html(order.telegram)}` : "",
      order.instagram ? `📷 Instagram: ${html(order.instagram)}` : "",
      order.email ? `✉️ ${html(order.email)}` : "",
    ].filter(Boolean);
    const delivery = [
      order.city ? `📍 ${html(order.city)}` : "",
      order.delivery_address ? `🚚 ${html(order.delivery_address)}` : "",
      order.comment ? `📝 ${html(order.comment)}` : "",
    ].filter(Boolean);
    const message = [
      `✨ <b>НОВЕ ЗАМОВЛЕННЯ №${html(number)}</b>`,
      `<i>VINTAZHKA · ${type}</i>`, "", `🛍 <b>${html(title)}</b>`, "",
      isCapsule ? "<b>СКЛАД КАПСУЛИ</b>" : "<b>ТОВАРИ</b>",
      ...items.map((item, index) => `${String(index + 1).padStart(2, "0")}. ${html(item.product_name)}`),
      "", "━━━━━━━━━━━━━━━━", `💰 <b>ДО СПЛАТИ: ${price(order.amount)}</b>`,
      "━━━━━━━━━━━━━━━━", "", "👤 <b>ПОКУПЕЦЬ</b>", html(customer), ...contacts,
      "", "🚚 <b>ДОСТАВКА ТА КОМЕНТАР</b>", ...(delivery.length ? delivery : ["Не вказано"]),
      "", `📦 <b>СТАТУС:</b> ${html(order.status === "new" ? "Нове" : order.status)}`,
    ].join("\n");

    // Telegram allows up to 1024 characters in a photo caption.
    // Keep a single post for each order, with the photograph above its details.
    const short = (value: unknown, limit: number) => {
      const str = display(value, "");
      return html(str.length > limit ? str.slice(0, limit - 1) + "…" : str);
    };
    const compactItems = items.slice(0, 8).map((item, index) =>
      `${index + 1}. ${short(item.product_name, 65)}`
    );
    if (items.length > 8) compactItems.push(`… та ще ${items.length - 8} товарів`);
    const compactContacts = [
      order.phone ? `📞 ${short(order.phone, 35)}` : "",
      order.telegram ? `💬 ${short(order.telegram, 40)}` : "",
      order.instagram ? `📷 ${short(order.instagram, 40)}` : "",
      order.email ? `✉️ ${short(order.email, 50)}` : "",
    ].filter(Boolean);
    const compactDelivery = [
      order.city ? `📍 ${short(order.city, 65)}` : "",
      order.delivery_address ? `🚚 ${short(order.delivery_address, 110)}` : "",
      order.comment ? `📝 ${short(order.comment, 150)}` : "",
    ].filter(Boolean);
    const buildCaption = (lines: string[]) => lines.filter((line) => line !== null).join("\n");
    const captionLines = [
      `✨ <b>НОВЕ ЗАМОВЛЕННЯ №${html(number)}</b>`,
      `<i>VINTAZHKA · ${type}</i>`, "",
      `🛍 <b>${short(title, 95)}</b>`, "",
      ...((isCapsule || items.length > 1) ? [isCapsule ? "<b>СКЛАД КАПСУЛИ</b>" : "<b>ТОВАРИ</b>", ...compactItems, ""] : []),
      `💰 <b>ДО СПЛАТИ: ${price(order.amount)}</b>`, "",
      "👤 <b>ПОКУПЕЦЬ</b>", short(customer, 75), ...compactContacts, "",
      "🚚 <b>ДОСТАВКА ТА КОМЕНТАР</b>",
      ...(compactDelivery.length ? compactDelivery : ["Не вказано"]), "",
      `📦 <b>СТАТУС:</b> ${short(order.status === "new" ? "Нове" : order.status, 30)}`,
    ];
    // Trim optional details, not the payment, customer, or order number.
    while (buildCaption(captionLines).length > 1000 && compactItems.length) {
      const item = compactItems.pop();
      const index = captionLines.indexOf(item!);
      if (index >= 0) captionLines.splice(index, 1);
    }
    for (const optionalLine of [...compactDelivery, ...compactContacts].reverse()) {
      if (buildCaption(captionLines).length <= 1000) break;
      const index = captionLines.indexOf(optionalLine);
      if (index >= 0) captionLines.splice(index, 1);
    }
    const caption = buildCaption(captionLines);

    if (photoUrl && caption.length <= 1024) {
      // One Telegram post: photo + formatted caption.
      // If Telegram rejects the photo, send text as the fallback.
      try {
        await telegram("sendPhoto", { photo: photoUrl, caption, parse_mode: "HTML" });
        notificationSent = true;
        photoSent = true;
      } catch (photoError) {
        console.warn("Photo post failed; attempting text fallback:", errorText(photoError));
      }
    }
    if (!notificationSent) {
      await telegram("sendMessage", {
        text: message, parse_mode: "HTML", disable_web_page_preview: true,
      });
      notificationSent = true;
    }
    // Mark only after Telegram confirms delivery.
    await markStatus(orderId, "sent");

    return { success: true, order_number: order.order_number, type: isCapsule ? "capsule" : items.length > 1 ? "order" : "product", items: items.length, photo_found: Boolean(photoUrl), photo_sent: photoSent };
  } catch (error) {
    // If the text may already have reached Telegram, never auto-retry it.
    // Network failures during sendMessage are ambiguous; flag for manual review.
    const detail = errorText(error);
    if (notificationSent) {
      console.error("Message delivered, status update uncertain:", detail);
      throw error;
    }
    // Do not automatically mark failed here: a network error may occur after
    // Telegram accepts the message, and retrying would create a duplicate.
    // The database claim is not automatically reissued; inspect manually.
    console.error("Notification uncertain; review before retry:", detail);
    throw error;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  if (!SECRET || req.headers.get("x-webhook-secret") !== SECRET) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await req.json();
    const orderId = body.order_id ?? (body.type === "INSERT" && body.schema === "public" && body.table === "orders" ? body.record?.id : null);
    if (typeof orderId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
      return Response.json({ error: "Invalid order ID" }, { status: 400 });
    }
    return Response.json(await notifyOrder(orderId));
  } catch (error) {
    console.error("Notification error:", errorText(error));
    return Response.json({ error: "Notification failed" }, { status: 500 });
  }
});

